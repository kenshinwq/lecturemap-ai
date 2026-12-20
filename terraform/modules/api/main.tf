# HTTP API: lectures (inside the VPC) and the AI functions (outside, because they call Bedrock).
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

variable "name" { type = string }
variable "region" { type = string }
variable "package" { type = object({ output_path = string, output_base64sha256 = string }) }
variable "media_bucket" { type = object({ id = string, arn = string }) }
variable "table" { type = object({ name = string, arn = string }) }
variable "network" { type = object({ subnet_ids = list(string), security_group_id = string }) }
variable "account_id" { type = string }
variable "speech_model" { type = string }
variable "speech_key" { type = string }
variable "model_ids" { type = list(string) }
variable "allowed_origins" { type = list(string) }
variable "users_table" { type = object({ name = string, arn = string }) }
variable "auth" { type = object({ issuer = string, client_id = string }) }
variable "daily_lectures" { type = object({ student = number, total = number }) }

locals {
  env = { TABLE_NAME = var.table.name, MEDIA_BUCKET = var.media_bucket.id }
}

module "lectures" {
  source  = "../function"
  name    = "${var.name}-lectures"
  handler = "api.handler"
  package = var.package
  timeout = 15
  vpc     = var.network
  environment = merge(local.env, {
    USERS_TABLE = var.users_table.name, STUDENT_LIMIT = var.daily_lectures.student, TOTAL_LIMIT = var.daily_lectures.total
  })
  statements = [
    { actions = ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:DeleteItem"], resources = [var.table.arn] },
    { actions = ["dynamodb:Query"], resources = ["${var.table.arn}/index/by-owner", var.users_table.arn] },
    { actions = ["dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"], resources = [var.users_table.arn] },
    { actions = ["s3:DeleteObject"], resources = [for k in ["audio", "slides", "transcript"] : "${var.media_bucket.arn}/${k}/*"] },
    { actions = ["s3:PutObject"], resources = ["${var.media_bucket.arn}/audio/*", "${var.media_bucket.arn}/slides/*"] },
    { actions = ["s3:GetObject"], resources = ["${var.media_bucket.arn}/audio/*"] },
  ]
}

locals {
  bedrock = { actions = ["bedrock:InvokeModel"], resources = [for m in var.model_ids : "arn:aws:bedrock:${var.region}::foundation-model/${m}"] }
  # API Gateway gives up after 30 s, so two models share what is left after everything else.
  ai = {
    examiner = { model_timeout = 12, statements = [] }
    ask      = { model_timeout = 12, statements = [{ actions = ["s3:GetObject"], resources = ["${var.media_bucket.arn}/transcript/*"] }] }
    links    = { model_timeout = 12, statements = [{ actions = ["dynamodb:UpdateItem"], resources = [var.users_table.arn] }] }
    # Speech 10 s and two models 7 s each leave 5 s for the start of the function and the database.
    oral = { model_timeout = 7, statements = [
      { actions = ["ssm:GetParameter"], resources = ["arn:aws:ssm:${var.region}:${var.account_id}:parameter${var.speech_key}"] },
    ] }
  }
}

module "ai" {
  source   = "../function"
  for_each = local.ai
  name     = "${var.name}-${each.key}"
  handler  = "${each.key}.handler"
  package  = var.package
  timeout  = 29
  memory   = 512
  environment = merge(local.env, {
    MODEL_IDS   = join(",", var.model_ids), MODEL_TIMEOUT = tostring(each.value.model_timeout)
    USERS_TABLE = var.users_table.name, SPEECH_MODEL = var.speech_model, SPEECH_KEY_PARAMETER = var.speech_key
  })
  statements = concat([
    { actions = ["dynamodb:GetItem", "dynamodb:UpdateItem"], resources = [var.table.arn] },
    local.bedrock,
  ], each.value.statements)
}

moved {
  from = module.examiner
  to   = module.ai["examiner"]
}

locals {
  functions = merge({ lectures = module.lectures }, module.ai)
}

resource "aws_apigatewayv2_api" "this" {
  name          = var.name
  protocol_type = "HTTP"
  cors_configuration {
    allow_origins = var.allowed_origins
    allow_methods = ["GET", "POST", "PUT", "DELETE"]
    allow_headers = ["content-type", "authorization"]
    max_age       = 3600
  }
}

resource "aws_apigatewayv2_integration" "this" {
  for_each               = local.functions
  api_id                 = aws_apigatewayv2_api.this.id
  integration_type       = "AWS_PROXY"
  integration_uri        = each.value.invoke_arn
  payload_format_version = "2.0"
}

# Requests without a valid Cognito token never reach the functions.
resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.this.id
  name             = "cognito"
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  jwt_configuration {
    issuer   = var.auth.issuer
    audience = [var.auth.client_id]
  }
}

resource "aws_apigatewayv2_route" "this" {
  for_each = {
    "GET /lectures"                             = "lectures"
    "POST /lectures"                            = "lectures"
    "GET /lectures/{id}"                        = "lectures"
    "DELETE /lectures/{id}"                     = "lectures"
    "PUT /lectures/{id}/progress"               = "lectures"
    "PUT /lectures/{id}/course"                 = "lectures"
    "GET /study"                                = "lectures"
    "PUT /courses"                              = "lectures"
    "POST /courses/links"                       = "links"
    "POST /lectures/{id}/ask"                   = "ask"
    "POST /lectures/{id}/topics/{topic}/answer" = "examiner"
    "POST /lectures/{id}/topics/{topic}/oral"   = "oral"
  }
  api_id             = aws_apigatewayv2_api.this.id
  route_key          = each.key
  target             = "integrations/${aws_apigatewayv2_integration.this[each.value].id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.this.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_rate_limit  = 10
    throttling_burst_limit = 20
  }
}

resource "aws_lambda_permission" "api" {
  for_each      = local.functions
  action        = "lambda:InvokeFunction"
  function_name = each.value.name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.this.execution_arn}/*/*"
}

output "id" { value = aws_apigatewayv2_api.this.id }
output "endpoint" { value = aws_apigatewayv2_api.this.api_endpoint }
output "functions" { value = [for k in concat(["lectures"], keys(local.ai)) : "${var.name}-${k}"] }
