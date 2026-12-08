"""API for signed-in students: lectures and progress. Runs inside the VPC."""
import time
import uuid

import aws
import users
from web import UserError, body, endpoint

MB = 1024 * 1024
MAX_AUDIO, MAX_SLIDES = 200 * MB, 20 * MB
AUDIO = {"audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/wav": "wav",
         "audio/x-wav": "wav", "audio/ogg": "ogg"}
SLIDES = {"application/pdf": "pdf"}
LECTURE_LANGUAGES = ("kk", "ru", "en")
OUTPUT_LANGUAGES = ("kk", "ru", "en")
UPLOAD_SECONDS, PLAY_SECONDS, DAY = 900, 4 * 3600, 86400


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


def new_item(data, audio_key, lid, owner):
    title, now = data.get("title"), int(time.time())
    if not isinstance(title, str) or not 0 < len(title.strip()) <= 120:
        raise UserError(400, "Название: от 1 до 120 символов.")
    return {"lecture_id": lid, "owner_id": owner, "title": title.strip(), "status": "UPLOADING", "created_at": now,
            "lecture_language": choice(data, "lecture_language", LECTURE_LANGUAGES),
            "output_language": choice(data, "output_language", OUTPUT_LANGUAGES),
            "has_slides": data.get("slides") is not None, "audio_key": audio_key, "attempts": 0,
            "audio_until": now + 7 * DAY, "expires_at": now + 30 * DAY}


def create(event):
    owner = users.user_id(event)
    data = body(event)
    mime = check_file(data.get("audio"), AUDIO, MAX_AUDIO, "Аудио")
    if data.get("slides") is not None:
        check_file(data["slides"], SLIDES, MAX_SLIDES, "Слайды")
    lid = str(uuid.uuid4())
    audio_key = f"audio/{lid}/lecture.{AUDIO[mime]}"
    item = new_item(data, audio_key, lid, owner)
    users.spend_upload(owner)
    uploads = {"audio": upload(audio_key, mime, MAX_AUDIO)}
    if item["has_slides"]:
        uploads = {**uploads, "slides": upload(f"slides/{lid}/slides.pdf", "application/pdf", MAX_SLIDES)}
    aws.table().put_item(Item=item)
    return 201, {"lecture_id": lid, "uploads": uploads}


def read(event):
    item = users.own_lecture(event)
    data = {"lecture_id": item["lecture_id"], "title": item["title"], "status": item["status"],
            "stage": item.get("stage")}
    if item["status"] != "COMPLETED":
        return 200, data
    url = aws.s3().generate_presigned_url(
        "get_object", Params={"Bucket": aws.bucket(), "Key": item["audio_key"]},
        ExpiresIn=PLAY_SECONDS) if int(item["audio_until"]) > time.time() else None
    return 200, {**data, "map": aws.unpack(item["result"]), "audio_url": url,
                 "progress": users.progress(users.user_id(event), item["lecture_id"])}


def mine(event):
    return 200, {"lectures": users.lectures(users.user_id(event))}


def save(event):
    colours = users.check_colours(body(event).get("topics"))
    item = users.own_lecture(event)
    users.save_progress(users.user_id(event), item, colours)
    return 200, {"saved": len(colours)}


ROUTES = {"GET /lectures": mine, "POST /lectures": create, "GET /lectures/{id}": read,
          "PUT /lectures/{id}/progress": save}


@endpoint
def handler(event):
    route = ROUTES.get(event.get("routeKey"))
    if not route:
        raise UserError(404, "Не найдено.")
    return route(event)
