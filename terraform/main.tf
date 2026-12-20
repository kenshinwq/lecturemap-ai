terraform {
  required_version = ">= 1.11"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }
  # Bucket and key come from env/<environment>.s3.tfbackend.
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = var.project, Environment = var.environment, ManagedBy = "terraform" }
  }
}

data "aws_caller_identity" "current" {}

locals {
  name    = "${var.project}-${var.environment}"
  account = data.aws_caller_identity.current.account_id
  origins = concat([module.web.url], var.extra_origins)
}

# One package for all functions; scripts/build.py creates build/lambda.
data "archive_file" "lambda" {
  type        = "zip"
  source_dir  = "${path.root}/../build/lambda"
  output_path = "${path.root}/../build/lambda.zip"
}

# ffmpeg makes this one big, so only the split function carries it.
data "archive_file" "media" {
  type             = "zip"
  source_dir       = "${path.root}/../build/media"
  output_path      = "${path.root}/../build/media.zip"
  output_file_mode = "0755"
}

# Created by hand so that its value never enters the Terraform state.
locals {
  speech_key_parameter = "/${var.project}/${var.environment}/groq-api-key"
}

module "network" {
  source   = "./modules/network"
  name     = local.name
  region   = var.region
  vpc_cidr = var.vpc_cidr
}

module "web" {
  source     = "./modules/web"
  name       = local.name
  account_id = local.account
  region     = var.region
  source_dir = "${path.root}/../src/frontend"
}

module "storage" {
  source          = "./modules/storage"
  name            = local.name
  account_id      = local.account
  allowed_origins = local.origins
}

module "pipeline" {
  source          = "./modules/pipeline"
  name            = local.name
  region          = var.region
  account_id      = local.account
  package         = data.archive_file.lambda
  media_bucket    = module.storage.media_bucket
  table           = module.storage.table
  model_ids       = var.model_ids
  max_concurrency = var.max_concurrency
  media_package   = data.archive_file.media
  network         = module.network
  part_seconds    = var.part_seconds
  speech_model    = var.speech_model
  speech_key      = local.speech_key_parameter
  chunk_chars     = var.chunk_chars
}

module "auth" {
  source = "./modules/auth"
  name   = local.name
  region = var.region
}

module "api" {
  source          = "./modules/api"
  name            = local.name
  region          = var.region
  package         = data.archive_file.lambda
  media_bucket    = module.storage.media_bucket
  table           = module.storage.table
  users_table     = module.storage.users_table
  network         = module.network
  model_ids       = var.model_ids
  allowed_origins = local.origins
  account_id      = local.account
  speech_model    = var.speech_model
  speech_key      = local.speech_key_parameter
  auth            = module.auth
  daily_lectures  = var.daily_lectures
}

module "monitoring" {
  source            = "./modules/monitoring"
  name              = local.name
  region            = var.region
  functions         = concat(module.api.functions, module.pipeline.functions)
  state_machine_arn = module.pipeline.state_machine_arn
  api_id            = module.api.id
  alert_email       = var.alert_email
  monthly_budget    = var.monthly_budget
}

# The site learns the API and sign-in addresses here, so no file has to be edited by hand.
resource "aws_s3_object" "config" {
  bucket        = module.web.bucket
  key           = "config.js"
  content       = <<-JS
    export const API = ${jsonencode(module.api.endpoint)};
    export const AUTH = ${jsonencode({ url = module.auth.endpoint, client = module.auth.client_id })};
  JS
  content_type  = "text/javascript; charset=utf-8"
  cache_control = "no-cache"
}
