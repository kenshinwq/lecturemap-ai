# LectureMap AI

Запись лекции превращается в карту тем. Приложение находит то, что прозвучало вслух, но не найдено на слайдах, и проверяет, что студент понял. Потом считает, что студент успел забыть, и каждый день выбирает темы для повторения до экзамена.

- **Спроси лекцию:** ответ только из записи, с местом, где это прозвучало.
- **Сегодня:** план до экзамена и прогноз, сколько ты вспомнишь.
- **Сессия:** все экзамены, готовность сейчас и по плану, прогресс по дням и пробный экзамен, который проверяет прогноз.
- **Проверка знаний:** тест сам решает, сколько вопросов задать, а тема подтверждается только вторым доказательством.
- **Курс:** все лекции предмета на одной карте со связями между темами.
- **Память:** кривые забывания и формулы с твоими числами.
- **Устный экзамен:** ответ голосом и уточняющий вопрос AI.

**Сайт:** https://d1j7bmp05knsyy.cloudfront.net ([пример лекции](https://d1j7bmp05knsyy.cloudfront.net/#/demo))

**Стек:** AWS (CloudFront, S3, API Gateway, Cognito, Lambda, Step Functions, EventBridge, DynamoDB, Bedrock/Qwen3, VPC, IAM, CloudWatch), Whisper (Groq), Terraform, Python 3.12, JavaScript без фреймворков.

- [Архитектура](docs/architecture.md)
- [Модель памяти: формулы и проверка](docs/memory-model.md)
- [Развёртывание и эксплуатация](docs/setup-guide.md)

## Проверка на своём компьютере
```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest
npm test
npx http-server src/frontend -p 8080
```
Пример лекции: http://localhost:8080/#/demo

Демо-материал: CS50, Week 7 (Harvard University, David J. Malan), [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Аудио обрезано и сжато.
