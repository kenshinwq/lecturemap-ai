variable "project" {
  type    = string
  default = "lecturemap"
}

variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "prod"], var.environment)
    error_message = "environment must be dev or prod."
  }
}

variable "region" {
  type    = string
  default = "eu-north-1"
}

variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "model_ids" {
  description = "Bedrock models in order of preference; the next one is used when the first fails."
  type        = list(string)
  default     = ["qwen.qwen3-235b-a22b-2507-v1:0", "qwen.qwen3-32b-v1:0"]
}

variable "max_concurrency" {
  description = "Text chunks analysed in parallel. Protects the Bedrock quota (backpressure)."
  type        = number
  default     = 3
}

variable "chunk_chars" {
  description = "Size of one text chunk. Smaller means more parallel branches."
  type        = number
  default     = 6000
}

variable "part_seconds" {
  description = "Length of one audio part sent to speech recognition. The API accepts up to 25 MB."
  type        = number
  default     = 600
  validation {
    condition     = var.part_seconds >= 60 && var.part_seconds <= 700
    error_message = "part_seconds must be between 60 and 700."
  }
}

variable "speech_model" {
  type    = string
  default = "whisper-large-v3"
}

variable "daily_lectures" {
  description = "Uploads per day: by one student and by everyone. Protects the Bedrock and Groq limits."
  type        = object({ student = number, total = number })
  default     = { student = 5, total = 30 }
}

variable "extra_origins" {
  description = "Additional browser origins, for example http://localhost:8080 in dev."
  type        = list(string)
  default     = []
}

variable "alert_email" {
  description = "Receives alarms and budget alerts. Empty disables e-mail."
  type        = string
  default     = ""
}

variable "monthly_budget" {
  type    = number
  default = 5
}
