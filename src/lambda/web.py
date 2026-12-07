"""HTTP helpers: one response envelope, user-facing errors, no leaked internals."""
import base64
import functools
import json
import logging
import re

log = logging.getLogger()
log.setLevel(logging.INFO)
UUID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")


class UserError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def reply(status, data=None, error=None):
    return {"statusCode": status,
            "headers": {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"},
            "body": json.dumps({"success": error is None, "data": data, "error": error},
                               ensure_ascii=False)}


def endpoint(fn):
    @functools.wraps(fn)
    def wrapper(event, context):
        try:
            return reply(*fn(event))
        except UserError as e:
            return reply(e.status, error=str(e))
        except Exception:
            log.exception("unhandled error, request %s", context.aws_request_id)
            return reply(500, error="Внутренняя ошибка. Попробуй ещё раз.")
    return wrapper


def body(event):
    raw = event.get("body") or ""
    try:
        value = json.loads(base64.b64decode(raw) if event.get("isBase64Encoded") else raw)
    except ValueError:
        raise UserError(400, "Некорректный запрос.") from None
    if not isinstance(value, dict):
        raise UserError(400, "Некорректный запрос.")
    return value


def lecture_id(event):
    value = (event.get("pathParameters") or {}).get("id", "")
    if not UUID.fullmatch(value):
        raise UserError(404, "Лекция не найдена.")
    return value
