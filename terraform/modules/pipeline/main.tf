# Event-driven processing: S3 upload -> EventBridge -> Step Functions (state_machine.tf).
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

variable "name" { type = string }
variable "region" { type = string }
variable "account_id" { type = string }
variable "package" { type = object({ output_path = string, output_base64sha256 = string }) }
variable "media_package" { type = object({ output_path = string, output_base64sha256 = string }) }
variable "network" { type = object({ subnet_ids = list(string), security_group_id = string }) }
variable "part_seconds" { type = number }
variable "speech_model" { type = string }
variable "speech_key" { type = string }
variable "media_bucket" { type = object({ id = string, arn = string }) }
variable "table" { type = object({ name = string, arn = string }) }
variable "model_ids" { type = list(string) }
variable "max_concurrency" { type = number }
variable "chunk_chars" { type = number }

locals {
  env = {
    TABLE_NAME           = var.table.name
    MEDIA_BUCKET         = var.media_bucket.id
    CHUNK_CHARS          = tostring(var.chunk_chars)
    PART_SECONDS         = tostring(var.part_seconds)
    MODEL_IDS            = join(",", var.model_ids)
    MODEL_TIMEOUT        = "130"
    SPEECH_MODEL         = var.speech_model
    SPEECH_KEY_PARAMETER = var.speech_key
  }
  work   = "${var.media_bucket.arn}/work/*"
  models = [for m in var.model_ids : "arn:aws:bedrock:${var.region}::foundation-model/${m}"]
  steps = {
    speech = [
      { actions = ["s3:GetObject", "s3:PutObject"], resources = [local.work] },
      { actions = ["ssm:GetParameter"], resources = ["arn:aws:ssm:${var.region}:${var.account_id}:parameter${var.speech_key}"] },
    ]
    prepare = [
      { actions = ["s3:GetObject", "s3:PutObject"], resources = [local.work] },
      { actions = ["s3:GetObject"], resources = ["${var.media_bucket.arn}/slides/*"] },
      { actions = ["s3:PutObject"], resources = ["${var.media_bucket.arn}/transcript/*"] },
      { actions = ["dynamodb:GetItem"], resources = [var.table.arn] },
    ]
    analyze = [
      { actions = ["s3:GetObject", "s3:PutObject"], resources = [local.work] },
      { actions = ["bedrock:InvokeModel"], resources = local.models },
    ]
    merge = [
      { actions = ["s3:GetObject", "s3:PutObject"], resources = [local.work] },
      { actions = ["bedrock:InvokeModel"], resources = local.models },
    ]
    lesson = [
      { actions = ["s3:GetObject", "s3:PutObject"], resources = [local.work] },
      { actions = ["bedrock:InvokeModel"], resources = local.models },
    ]
    finish = [
      { actions = ["s3:GetObject"], resources = [local.work] },
      { actions = ["dynamodb:UpdateItem"], resources = [var.table.arn] },
    ]
  }
}

module "step" {
  source      = "../function"
  for_each    = local.steps
  name        = "${var.name}-${each.key}"
  handler     = "${each.key}.handler"
  package     = var.package
  environment = local.env
  statements  = each.value
  # Two models, 130 s each, plus overhead. A lesson needs three answers: the text, the questions and their check.
  timeout = each.key == "lesson" ? 840 : 300
  memory  = 512
}

# Decodes uploaded files, so it lives in the network without internet access.
module "split" {
  source      = "../function"
  name        = "${var.name}-split"
  handler     = "split.handler"
  package     = var.media_package
  environment = local.env
  vpc         = var.network
  timeout     = 900
  memory      = 2048
  disk        = 2048
  statements = [
    { actions = ["s3:GetObject"], resources = ["${var.media_bucket.arn}/audio/*"] },
    { actions = ["s3:PutObject"], resources = [local.work] },
  ]
}

resource "aws_cloudwatch_event_rule" "uploaded" {
  name = "${var.name}-audio-uploaded"
  event_pattern = jsonencode({
    source        = ["aws.s3"]
    "detail-type" = ["Object Created"]
    detail        = { bucket = { name = [var.media_bucket.id] }, object = { key = [{ prefix = "audio/" }] } }
  })
}

resource "aws_cloudwatch_event_target" "pipeline" {
  rule     = aws_cloudwatch_event_rule.uploaded.name
  arn      = aws_sfn_state_machine.this.arn
  role_arn = aws_iam_role.events.arn
}

resource "aws_iam_role" "events" {
  name = "${var.name}-events"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "events.amazonaws.com" } }]
  })
}

resource "aws_iam_role_policy" "events" {
  name = "start-pipeline"
  role = aws_iam_role.events.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "states:StartExecution", Resource = aws_sfn_state_machine.this.arn }]
  })
}

output "functions" { value = [for k in concat(["split"], keys(local.steps)) : "${var.name}-${k}"] }
output "state_machine_arn" { value = aws_sfn_state_machine.this.arn }
