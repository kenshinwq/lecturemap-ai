# LectureMap AI

Запись лекции превращается в карту тем. Приложение находит то, что прозвучало вслух, но не найдено на слайдах, и проверяет, что студент понял.

**Сайт:** https://d1j7bmp05knsyy.cloudfront.net ([пример лекции](https://d1j7bmp05knsyy.cloudfront.net/#/demo))

**Стек:** AWS (CloudFront, S3, API Gateway, Cognito, Lambda, Step Functions, EventBridge, DynamoDB, Bedrock/Qwen3, VPC, IAM, CloudWatch), Whisper (Groq), Terraform, Python 3.12, JavaScript без фреймворков.

- [Архитектура](docs/architecture.md)
- [Развёртывание и эксплуатация](docs/setup-guide.md)

## Проверка на своём компьютере
```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest
npx http-server src/frontend -p 8080
```
Пример лекции: http://localhost:8080/#/demo

Демо-материал: CS50, Week 7 (Harvard University, David J. Malan), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Аудио обрезано и сжато.
