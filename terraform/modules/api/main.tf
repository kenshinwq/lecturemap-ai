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
variable "access_code_hash" {
  type      = string
  sensitive = true
}

locals {
  env = { TABLE_NAME = var.table.name, MEDIA_BUCKET = var.media_bucket.id }
}

module "lectures" {
  source      = "../function"
  name        = "${var.name}-lectures"
  handler     = "api.handler"
  package     = var.package
  timeout     = 15
  vpc         = var.network
  environment = merge(local.env, { ACCESS_CODE_HASH = var.access_code_hash })
  statements = [
    { actions = ["dynamodb:PutItem", "dynamodb:GetItem"], resources = [var.table.arn] },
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
    allow_methods = ["GET", "POST"]
    allow_headers = ["content-type", "x-access-code"]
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

resource "aws_apigatewayv2_route" "this" {
  for_each  = { "POST /lectures" = "lectures", "GET /lectures/{id}" = "lectures", "POST /lectures/{id}/topics/{topic}/answer" = "examiner" }
  api_id    = aws_apigatewayv2_api.this.id
  route_key = each.key
  target    = "integrations/${aws_apigatewayv2_integration.this[each.value].id}"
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
