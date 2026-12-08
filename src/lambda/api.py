"""Public API: create a lecture (upload links) and read its state. Runs inside the VPC."""
import hashlib
import hmac
import os
import time
import uuid

import aws
from web import UserError, body, endpoint, lecture_id

MB = 1024 * 1024
MAX_AUDIO, MAX_SLIDES = 200 * MB, 20 * MB
AUDIO = {"audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/wav": "wav",
         "audio/x-wav": "wav", "audio/ogg": "ogg"}
SLIDES = {"application/pdf": "pdf"}
LECTURE_LANGUAGES = ("kk", "ru", "en")
OUTPUT_LANGUAGES = ("kk", "ru", "en")
UPLOAD_SECONDS, PLAY_SECONDS, DAY = 900, 4 * 3600, 86400


def check_code(event):
    given = (event.get("headers") or {}).get("x-access-code", "")
    digest = hashlib.sha256(given.encode()).hexdigest()
    if not hmac.compare_digest(digest, os.environ["ACCESS_CODE_HASH"]):
        raise UserError(403, "Неверный код доступа.")


def check_file(info, allowed, limit, name):
    mime = info.get("type") if isinstance(info, dict) else None
    if not isinstance(mime, str) or mime not in allowed:
        raise UserError(400, f"{name}: неподдерживаемый формат.")
    if type(info.get("size")) is not int or not 0 < info["size"] <= limit:
        raise UserError(400, f"{name}: размер должен быть до {limit // MB} МБ.")
    return mime


def choice(data, field, allowed):
    if data.get(field) not in allowed:
        raise UserError(400, f"Некорректное поле {field}.")
    return data[field]


def upload(key, mime, limit):
    return aws.s3().generate_presigned_post(
        Bucket=aws.bucket(), Key=key, Fields={"Content-Type": mime}, ExpiresIn=UPLOAD_SECONDS,
        Conditions=[{"Content-Type": mime}, ["content-length-range", 1, limit]])


def new_item(data, audio_key, lid):
    title, now = data.get("title"), int(time.time())
    if not isinstance(title, str) or not 0 < len(title.strip()) <= 120:
        raise UserError(400, "Название: от 1 до 120 символов.")
    return {"lecture_id": lid, "title": title.strip(), "status": "UPLOADING", "created_at": now,
            "lecture_language": choice(data, "lecture_language", LECTURE_LANGUAGES),
            "output_language": choice(data, "output_language", OUTPUT_LANGUAGES),
            "has_slides": data.get("slides") is not None, "audio_key": audio_key, "attempts": 0,
            "audio_until": now + 7 * DAY, "expires_at": now + 30 * DAY}


def create(event):
    check_code(event)
    data = body(event)
    mime = check_file(data.get("audio"), AUDIO, MAX_AUDIO, "Аудио")
    if data.get("slides") is not None:
        check_file(data["slides"], SLIDES, MAX_SLIDES, "Слайды")
    lid = str(uuid.uuid4())
    audio_key = f"audio/{lid}/lecture.{AUDIO[mime]}"
    item = new_item(data, audio_key, lid)
    uploads = {"audio": upload(audio_key, mime, MAX_AUDIO)}
    if item["has_slides"]:
        uploads = {**uploads, "slides": upload(f"slides/{lid}/slides.pdf", "application/pdf", MAX_SLIDES)}
    aws.table().put_item(Item=item)
    return 201, {"lecture_id": lid, "uploads": uploads}


def read(event):
    item = aws.table().get_item(Key={"lecture_id": lecture_id(event)}).get("Item")
    if not item:
        raise UserError(404, "Лекция не найдена.")
    data = {"lecture_id": item["lecture_id"], "title": item["title"], "status": item["status"],
            "stage": item.get("stage")}
    if item["status"] != "COMPLETED":
        return 200, data
    url = aws.s3().generate_presigned_url(
        "get_object", Params={"Bucket": aws.bucket(), "Key": item["audio_key"]},
        ExpiresIn=PLAY_SECONDS) if int(item["audio_until"]) > time.time() else None
    return 200, {**data, "map": aws.unpack(item["result"]), "audio_url": url}


ROUTES = {"POST /lectures": create, "GET /lectures/{id}": read}


@endpoint
def handler(event):
    route = ROUTES.get(event.get("routeKey"))
    if not route:
        raise UserError(404, "Не найдено.")
    return route(event)
