# A Lambda function with its own role and log group. Used for every function in the project.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

variable "name" { type = string }
variable "handler" { type = string }
variable "package" { type = object({ output_path = string, output_base64sha256 = string }) }
variable "environment" { type = map(string) }
variable "timeout" { type = number }
variable "memory" {
  type    = number
  default = 256
}
variable "disk" {
  description = "Size of /tmp, MB."
  type        = number
  default     = 512
}
variable "statements" {
  description = "Exact permissions of this function."
  type        = list(object({ actions = list(string), resources = list(string) }))
}
variable "vpc" {
  type    = object({ subnet_ids = list(string), security_group_id = string })
  default = null
}

resource "aws_iam_role" "this" {
  name = var.name
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }]
  })
}

resource "aws_cloudwatch_log_group" "this" {
  name              = "/aws/lambda/${var.name}"
  retention_in_days = 14
}

resource "aws_iam_role_policy" "this" {
  name = "access"
  role = aws_iam_role.this.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [{
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = ["${aws_cloudwatch_log_group.this.arn}:*"]
      }],
      [for s in var.statements : { Effect = "Allow", Action = s.actions, Resource = s.resources }],
      # AWS supports only "*" for the network-interface calls a VPC function needs.
      var.vpc == null ? [] : [{
        Effect   = "Allow"
        Action   = ["ec2:CreateNetworkInterface", "ec2:DescribeNetworkInterfaces", "ec2:DescribeSubnets", "ec2:DeleteNetworkInterface", "ec2:AssignPrivateIpAddresses", "ec2:UnassignPrivateIpAddresses"]
        Resource = ["*"]
      }],
    )
  })
}

resource "aws_lambda_function" "this" {
  function_name    = var.name
  role             = aws_iam_role.this.arn
  runtime          = "python3.12"
  handler          = var.handler
  filename         = var.package.output_path
  source_code_hash = var.package.output_base64sha256
  timeout          = var.timeout
  memory_size      = var.memory

  ephemeral_storage { size = var.disk }

  environment { variables = var.environment }

  dynamic "vpc_config" {
    for_each = var.vpc == null ? [] : [var.vpc]
    content {
      subnet_ids         = vpc_config.value.subnet_ids
      security_group_ids = [vpc_config.value.security_group_id]
    }
  }

  depends_on = [aws_iam_role_policy.this, aws_cloudwatch_log_group.this]
}

output "arn" { value = aws_lambda_function.this.arn }
output "invoke_arn" { value = aws_lambda_function.this.invoke_arn }
output "name" { value = aws_lambda_function.this.function_name }
