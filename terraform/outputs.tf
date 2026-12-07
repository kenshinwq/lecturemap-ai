output "site_url" { value = module.web.url }
output "api_endpoint" { value = module.api.endpoint }
output "state_machine_arn" { value = module.pipeline.state_machine_arn }
output "dashboard" { value = module.monitoring.dashboard }
output "speech_key_parameter" { value = local.speech_key_parameter }
