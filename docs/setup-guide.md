# Развёртывание и эксплуатация

Нужны AWS CLI 2.32+, Terraform 1.11+, Python 3.12. Команды для PowerShell из корня проекта.

## Развёртывание
Вход в AWS:
```powershell
aws login --profile lecturemap --region eu-north-1
```
```powershell
$env:AWS_PROFILE = "lecturemap"
```
Бакет для состояния Terraform, один раз:
```powershell
terraform -chdir=terraform/bootstrap init
terraform -chdir=terraform/bootstrap apply
$bucket = terraform -chdir=terraform/bootstrap output -raw state_bucket
```
Секреты, файл не попадает в Git. Придумай длинный код доступа:
```powershell
$code = "ПРИДУМАЙ-ДЛИННЫЙ-КОД"
$hash = -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($code)) | ForEach-Object { $_.ToString("x2") })
"access_code_hash = `"$hash`"`nalert_email = `"ПОЧТА`"" | Out-File terraform/secrets.auto.tfvars -Encoding ascii
```
Ключ Groq: создай его на https://console.groq.com/keys. Затем в AWS открой Systems Manager → Parameter Store → Create parameter, имя `/lecturemap/dev/groq-api-key`, тип **SecureString**, и вставь ключ в Value.

Приложение:
```powershell
.venv\Scripts\python scripts/build.py
terraform -chdir=terraform init "-backend-config=env/dev.s3.tfbackend" "-backend-config=bucket=$bucket"
terraform -chdir=terraform apply "-var-file=env/dev.tfvars"
terraform -chdir=terraform output site_url
```
Для prod используй файлы `env/prod.*` и `init -reconfigure`.

## Мониторинг
- Панель: `terraform -chdir=terraform output dashboard`
- Тревоги: сбой обработки и ошибки API 5xx, письмо на `alert_email` после подтверждения подписки.
- Бюджет: письмо при 50% от $5, кредиты не вычитаются.

## Стоимость
Постоянно работающих серверов и NAT нет, простой почти ничего не стоит. Основные расходы это токены Bedrock, они оплачиваются кредитами Free Plan. Whisper на Groq работает на бесплатном тарифе. Фактическую цену лекции ещё предстоит измерить.

## Неполадки
| Симптом | Что делать |
|---|---|
| `account is currently being verified` | AWS проверяет новый аккаунт, подождать до 2 часов |
| Шаг `Recognize`: `SpeechRejected` | Проверить ключ Groq в Parameter Store |
| Шаг `Recognize` долго повторяется | Исчерпан часовой лимит Groq, обработка продолжится сама |
| Статус `FAILED` | Step Functions → последний запуск → красный шаг |
| Ошибка CORS | Адрес сайта должен быть в `extra_origins` |
| «Неверный код доступа» | Пересчитать hash и выполнить apply |
| Нет `build/lambda` | Запустить `scripts/build.py` |

## Удаление
```powershell
terraform -chdir=terraform destroy "-var-file=env/dev.tfvars"
```
