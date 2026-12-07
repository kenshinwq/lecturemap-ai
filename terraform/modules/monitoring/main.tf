# Dashboard, alarms and a spending alert.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

variable "name" { type = string }
variable "region" { type = string }
variable "functions" { type = list(string) }
variable "state_machine_arn" { type = string }
variable "api_id" { type = string }
variable "alert_email" { type = string }
variable "monthly_budget" { type = number }

locals {
  emails = var.alert_email == "" ? [] : [var.alert_email]
  widgets = [
    { title = "Pipeline runs", stat = "Sum", metrics = [for m in ["ExecutionsSucceeded", "ExecutionsFailed"] : ["AWS/States", m, "StateMachineArn", var.state_machine_arn]] },
    { title = "Pipeline time, ms", stat = "Average", metrics = [["AWS/States", "ExecutionTime", "StateMachineArn", var.state_machine_arn]] },
    { title = "Parallel Lambda runs", stat = "Maximum", metrics = [for f in var.functions : ["AWS/Lambda", "ConcurrentExecutions", "FunctionName", f]] },
    { title = "Lambda errors", stat = "Sum", metrics = [for f in var.functions : ["AWS/Lambda", "Errors", "FunctionName", f]] },
    { title = "Lambda time, ms", stat = "Average", metrics = [for f in var.functions : ["AWS/Lambda", "Duration", "FunctionName", f]] },
    { title = "API requests", stat = "Sum", metrics = [for m in ["Count", "4xx", "5xx"] : ["AWS/ApiGateway", m, "ApiId", var.api_id]] },
  ]
}

resource "aws_cloudwatch_dashboard" "this" {
  dashboard_name = var.name
  dashboard_body = jsonencode({
    widgets = [for i, w in local.widgets : {
      type       = "metric", x = (i % 3) * 8, y = floor(i / 3) * 6, width = 8, height = 6
      properties = { title = w.title, region = var.region, stat = w.stat, period = 60, metrics = w.metrics }
    }]
  })
}

resource "aws_sns_topic" "alerts" { name = "${var.name}-alerts" }

resource "aws_sns_topic_subscription" "email" {
  for_each  = toset(local.emails)
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = each.value
}

resource "aws_cloudwatch_metric_alarm" "this" {
  for_each = {
    pipeline-failed = { ns = "AWS/States", metric = "ExecutionsFailed", dims = { StateMachineArn = var.state_machine_arn } }
    api-5xx         = { ns = "AWS/ApiGateway", metric = "5xx", dims = { ApiId = var.api_id } }
  }
  alarm_name          = "${var.name}-${each.key}"
  namespace           = each.value.ns
  metric_name         = each.value.metric
  dimensions          = each.value.dims
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_budgets_budget" "monthly" {
  count        = length(local.emails)
  name         = "${var.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  # Count spending before credits are applied, otherwise the alert stays silent.
  cost_types { include_credit = false }
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 50
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = local.emails
  }
}

output "dashboard" { value = "https://${var.region}.console.aws.amazon.com/cloudwatch/home?region=${var.region}#dashboards/dashboard/${var.name}" }
