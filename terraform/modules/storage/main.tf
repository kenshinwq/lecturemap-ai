# Private media bucket (temporary files) and the lectures table.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

variable "name" { type = string }
variable "account_id" { type = string }
variable "allowed_origins" { type = list(string) }

resource "aws_s3_bucket" "media" {
  bucket        = "${var.name}-media-${var.account_id}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "media" {
  bucket                  = aws_s3_bucket.media.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_policy" "media" {
  bucket = aws_s3_bucket.media.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "HttpsOnly", Effect = "Deny", Principal = "*", Action = "s3:*"
      Resource  = [aws_s3_bucket.media.arn, "${aws_s3_bucket.media.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.media]
}

resource "aws_s3_bucket_cors_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  cors_rule {
    allowed_methods = ["GET", "HEAD", "POST"]
    allowed_origins = var.allowed_origins
    allowed_headers = ["*"]
    max_age_seconds = 3600
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  dynamic "rule" {
    for_each = { "audio/" = 31, "slides/" = 8, "work/" = 1, "transcript/" = 181 }
    content {
      id     = "expire-${trimsuffix(rule.key, "/")}"
      status = "Enabled"
      filter { prefix = rule.key }
      expiration { days = rule.value }
    }
  }
}

resource "aws_s3_bucket_notification" "media" {
  bucket      = aws_s3_bucket.media.id
  eventbridge = true
}

resource "aws_dynamodb_table" "lectures" {
  name         = "${var.name}-lectures"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "lecture_id"

  attribute {
    name = "lecture_id"
    type = "S"
  }
  attribute {
    name = "owner_id"
    type = "S"
  }
  attribute {
    name = "created_at"
    type = "N"
  }

  # "My lectures", without the heavy map itself.
  global_secondary_index {
    name               = "by-owner"
    projection_type    = "INCLUDE"
    non_key_attributes = ["title", "status", "topic_count"]
    key_schema {
      attribute_name = "owner_id"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "created_at"
      key_type       = "RANGE"
    }
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }
}

# One row per student and lecture: topic colours. Also the daily upload counters.
resource "aws_dynamodb_table" "users" {
  name         = "${var.name}-users"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "user_id"
  range_key    = "lecture_id"

  attribute {
    name = "user_id"
    type = "S"
  }
  attribute {
    name = "lecture_id"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }
}

output "media_bucket" { value = { id = aws_s3_bucket.media.id, arn = aws_s3_bucket.media.arn } }
output "table" { value = { name = aws_dynamodb_table.lectures.name, arn = aws_dynamodb_table.lectures.arn } }
output "users_table" { value = { name = aws_dynamodb_table.users.name, arn = aws_dynamodb_table.users.arn } }
