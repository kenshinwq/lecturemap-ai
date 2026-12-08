# HTTP API: lectures (inside the VPC) and examiner (outside, because it calls Bedrock).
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
    { actions = ["dynamodb:PutItem", "dynamodb:GetItem"], resources = [var.table.arn] },
    { actions = ["dynamodb:Query"], resources = ["${var.table.arn}/index/by-owner", var.users_table.arn] },
    { actions = ["dynamodb:GetItem", "dynamodb:UpdateItem"], resources = [var.users_table.arn] },
    { actions = ["s3:PutObject"], resources = ["${var.media_bucket.arn}/audio/*", "${var.media_bucket.arn}/slides/*"] },
    { actions = ["s3:GetObject"], resources = ["${var.media_bucket.arn}/audio/*"] },
  ]
}

module "examiner" {
  source  = "../function"
  name    = "${var.name}-examiner"
  handler = "examiner.handler"
  package = var.package
  # API Gateway gives up after 30 s; two models at 12 s each fit inside.
  timeout     = 29
  environment = merge(local.env, { MODEL_IDS = join(",", var.model_ids), MODEL_TIMEOUT = "12" })
  statements = [
    { actions = ["dynamodb:GetItem", "dynamodb:UpdateItem"], resources = [var.table.arn] },
    { actions = ["bedrock:InvokeModel"], resources = [for m in var.model_ids : "arn:aws:bedrock:${var.region}::foundation-model/${m}"] },
  ]
}

resource "aws_apigatewayv2_api" "this" {
  name          = var.name
  protocol_type = "HTTP"
  cors_configuration {
    allow_origins = var.allowed_origins
    allow_methods = ["GET", "POST", "PUT"]
    allow_headers = ["content-type", "authorization"]
    max_age       = 3600
  }
}

resource "aws_apigatewayv2_integration" "this" {
  for_each               = { lectures = module.lectures, examiner = module.examiner }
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
    "PUT /lectures/{id}/progress"               = "lectures"
    "POST /lectures/{id}/topics/{topic}/answer" = "examiner"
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
  for_each      = { lectures = module.lectures.name, examiner = module.examiner.name }
  action        = "lambda:InvokeFunction"
  function_name = each.value
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.this.execution_arn}/*/*"
}

output "id" { value = aws_apigatewayv2_api.this.id }
output "endpoint" { value = aws_apigatewayv2_api.this.api_endpoint }
output "functions" { value = ["${var.name}-lectures", "${var.name}-examiner"] }
