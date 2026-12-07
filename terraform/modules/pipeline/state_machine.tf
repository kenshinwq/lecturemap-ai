locals {
  key = { lecture_id = { "S.$" = "$.lecture_id" } }

  fail = [{ ErrorEquals = ["States.ALL"], ResultPath = "$.error", Next = "MarkFailed" }]

  retry = [{
    ErrorEquals = [
      "ModelUnavailable", "InvalidModelOutput", "Lambda.ServiceException", "Lambda.AWSLambdaException",
      "Lambda.SdkClientException", "Lambda.TooManyRequestsException",
    ]
    IntervalSeconds = 5, BackoffRate = 2, MaxAttempts = 4, MaxDelaySeconds = 60, JitterStrategy = "FULL"
  }]

  # Speech recognition has an hourly quota, so it waits longer.
  speech_retry = concat([{
    ErrorEquals     = ["SpeechUnavailable"]
    IntervalSeconds = 15, BackoffRate = 2, MaxAttempts = 8, MaxDelaySeconds = 900, JitterStrategy = "FULL"
  }], local.retry)

  definition = {
    Comment        = "Lecture audio -> parallel speech recognition -> parallel analysis -> map"
    StartAt        = "ReadEvent"
    TimeoutSeconds = 7200
    States = {
      ReadEvent = {
        Type = "Pass"
        Parameters = {
          "bucket.$"     = "$.detail.bucket.name"
          "key.$"        = "$.detail.object.key"
          "lecture_id.$" = "States.ArrayGetItem(States.StringSplit($.detail.object.key, '/'), 1)"
        }
        Next = "MarkProcessing"
      }

      # The condition makes repeated S3 events harmless: only the first one is processed.
      MarkProcessing = {
        Type     = "Task"
        Resource = "arn:aws:states:::dynamodb:updateItem"
        Parameters = {
          TableName                 = var.table.name
          Key                       = local.key
          UpdateExpression          = "SET #s = :new"
          ConditionExpression       = "#s = :old"
          ExpressionAttributeNames  = { "#s" = "status" }
          ExpressionAttributeValues = { ":new" = { S = "PROCESSING" }, ":old" = { S = "UPLOADING" } }
          ReturnValues              = "ALL_NEW"
        }
        ResultSelector = {
          "lecture_language.$" = "$.Attributes.lecture_language.S"
          "output_language.$"  = "$.Attributes.output_language.S"
        }
        ResultPath = "$.item"
        Catch = concat([{
          ErrorEquals = ["DynamoDB.ConditionalCheckFailedException", "DynamoDb.ConditionalCheckFailedException"]
          Next        = "AlreadyProcessed"
        }], local.fail)
        Next = "Split"
      }
      AlreadyProcessed = { Type = "Succeed" }

      Split = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = module.split.arn
          Payload = {
            "lecture_id.$" = "$.lecture_id"
            "key.$"        = "$.key"
            "language.$"   = "$.item.lecture_language"
          }
        }
        ResultSelector = { "parts.$" = "$.Payload.parts", "count.$" = "States.ArrayLength($.Payload.parts)" }
        ResultPath     = "$.split"
        Retry          = local.retry
        Catch          = local.fail
        Next           = "RecognizeSpeech"
      }

      RecognizeSpeech = {
        Type           = "Map"
        ItemsPath      = "$.split.parts"
        MaxConcurrency = var.max_concurrency
        ItemProcessor = {
          ProcessorConfig = { Mode = "INLINE" }
          StartAt         = "Recognize"
          States = {
            Recognize = {
              Type           = "Task"
              Resource       = "arn:aws:states:::lambda:invoke"
              Parameters     = { FunctionName = module.step["speech"].arn, "Payload.$" = "$" }
              ResultSelector = { "segments.$" = "$.Payload.segments" }
              Retry          = local.speech_retry
              End            = true
            }
          }
        }
        ResultPath = null
        Catch      = local.fail
        Next       = "Prepare"
      }

      Prepare = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = module.step["prepare"].arn
          Payload = {
            "lecture_id.$"      = "$.lecture_id"
            "output_language.$" = "$.item.output_language"
            "part_count.$"      = "$.split.count"
          }
        }
        ResultSelector = { "chunks.$" = "$.Payload.chunks", "count.$" = "States.ArrayLength($.Payload.chunks)" }
        ResultPath     = "$.prepared"
        Retry          = local.retry
        Catch          = local.fail
        Next           = "AnalyzeChunks"
      }

      AnalyzeChunks = {
        Type           = "Map"
        ItemsPath      = "$.prepared.chunks"
        MaxConcurrency = var.max_concurrency
        ItemProcessor = {
          ProcessorConfig = { Mode = "INLINE" }
          StartAt         = "Analyze"
          States = {
            Analyze = {
              Type           = "Task"
              Resource       = "arn:aws:states:::lambda:invoke"
              Parameters     = { FunctionName = module.step["analyze"].arn, "Payload.$" = "$" }
              ResultSelector = { "topics.$" = "$.Payload.topics" }
              Retry          = local.retry
              End            = true
            }
          }
        }
        ResultPath = null
        Catch      = local.fail
        Next       = "Merge"
      }

      Merge = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = module.step["merge"].arn
          Payload = {
            "lecture_id.$"      = "$.lecture_id"
            "output_language.$" = "$.item.output_language"
            "chunk_count.$"     = "$.prepared.count"
          }
        }
        Retry = local.retry
        Catch = local.fail
        End   = true
      }

      MarkFailed = {
        Type     = "Task"
        Resource = "arn:aws:states:::dynamodb:updateItem"
        Parameters = {
          TableName                 = var.table.name
          Key                       = local.key
          UpdateExpression          = "SET #s = :new"
          ConditionExpression       = "attribute_exists(lecture_id)"
          ExpressionAttributeNames  = { "#s" = "status" }
          ExpressionAttributeValues = { ":new" = { S = "FAILED" } }
        }
        Next = "Failed"
      }
      Failed = { Type = "Fail", Error = "LectureFailed", Cause = "See the execution history" }
    }
  }
}

resource "aws_iam_role" "sfn" {
  name = "${var.name}-pipeline"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "states.amazonaws.com" } }]
  })
}

resource "aws_iam_role_policy" "sfn" {
  name = "run-pipeline"
  role = aws_iam_role.sfn.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "lambda:InvokeFunction", Resource = concat([module.split.arn], [for s in module.step : s.arn]) },
      { Effect = "Allow", Action = "dynamodb:UpdateItem", Resource = var.table.arn },
    ]
  })
}

resource "aws_sfn_state_machine" "this" {
  name       = "${var.name}-pipeline"
  role_arn   = aws_iam_role.sfn.arn
  definition = jsonencode(local.definition)
  depends_on = [aws_iam_role_policy.sfn]
}
