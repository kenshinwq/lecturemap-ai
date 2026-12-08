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
Постоянно работающих серверов и NAT нет, простой почти ничего не стоит. Основные расходы это токены Bedrock, они оплачиваются кредитами Free Plan. Whisper на Groq работает на бесплатном тарифе.

Замер 7 декабря 2026: лекция CS50, 2 ч 15 мин, 89 слайдов, 157 секунд от загрузки до карты. Расчёт по токенам и времени из логов и ценам региона eu-north-1:

| Статья | Расход | Цена |
|---|---|---|
| Bedrock, Qwen3 235B ($0,22 за 1 млн входных токенов, $0,88 за 1 млн выходных) | разбор и карта | $0,020 |
| Lambda | 52 вызова, 147 ГБ-с | $0,002 по прайсу, входит в бесплатные 400 000 ГБ-с в месяц |
| Whisper на Groq | бесплатный тариф | $0 |
| **Итого за лекцию** | | **около $0,02** |

Не учтены копеечные расходы на S3, DynamoDB и API Gateway, и проверки ответов студента.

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
