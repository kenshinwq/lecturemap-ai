"""What belongs to one student: lectures, progress and the daily upload limit.

API Gateway has already verified the Cognito token, so the user id in the event can be trusted.
"""
import os
import re
import time

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

import aws
from web import UserError, lecture_id

COLOURS = ("green", "yellow", "red")
TOPIC = re.compile(r"t\d{1,3}")
MAX_TOPICS, MAX_LECTURES = 200, 50
HOUR, DAY = 3600, 86400


def user_id(event):
    try:
        return event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]
    except (KeyError, TypeError):
        raise UserError(401, "Войди в аккаунт.") from None


def own_lecture(event):
    user = user_id(event)
    item = aws.table().get_item(Key={"lecture_id": lecture_id(event)}).get("Item")
    # Lectures made before accounts have no owner. They expire 30 days after upload.
    if not item or item.get("owner_id", user) != user:
        raise UserError(404, "Лекция не найдена.")
    return item


def _count(who, limit, message):
    now = int(time.time())
    try:
        aws.users().update_item(
            Key={"user_id": who, "lecture_id": time.strftime("uploads#%Y-%m-%d", time.gmtime(now))},
            UpdateExpression="SET expires_at = :e ADD uploads :one",
            ConditionExpression="attribute_not_exists(uploads) OR uploads < :max",
            ExpressionAttributeValues={":e": now + 2 * DAY, ":one": 1, ":max": limit})
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise UserError(429, message) from None
        raise


def spend_upload(user):
    limit = int(os.environ["STUDENT_LIMIT"])
    _count(user, limit, f"Сегодня уже загружено лекций: {limit}. Больше можно завтра.")
    _count("everyone", int(os.environ["TOTAL_LIMIT"]), "Сервис разобрал максимум лекций на сегодня. Попробуй завтра.")


def check_colours(value):
    if (not isinstance(value, dict) or not 0 < len(value) <= MAX_TOPICS
            or not all(TOPIC.fullmatch(t) and c in COLOURS for t, c in value.items())):
        raise UserError(400, "Некорректный прогресс.")
    return value


def _colours(row):
    return {k: v for k, v in row.items() if TOPIC.fullmatch(k)}


def progress(user, lid):
    return _colours(aws.users().get_item(Key={"user_id": user, "lecture_id": lid}).get("Item") or {})


def save_progress(user, item, colours):
    # Every topic is its own attribute, so two devices never overwrite each other's topics.
    sets = ", ".join(f"{t} = :{t}" for t in colours)
    aws.users().update_item(
        Key={"user_id": user, "lecture_id": item["lecture_id"]}, UpdateExpression=f"SET expires_at = :e, {sets}",
        ExpressionAttributeValues={":e": item["expires_at"], **{f":{t}": c for t, c in colours.items()}})


def lectures(user):
    found = aws.table().query(IndexName="by-owner", KeyConditionExpression=Key("owner_id").eq(user),
                              ScanIndexForward=False, Limit=MAX_LECTURES)["Items"]
    rows = aws.users().query(KeyConditionExpression=Key("user_id").eq(user))["Items"]
    done = {r["lecture_id"]: sum(c == "green" for c in _colours(r).values()) for r in rows}
    # An upload that never arrived is not a lecture.
    alive = [i for i in found if i["status"] != "UPLOADING" or int(i["created_at"]) > time.time() - HOUR]
    return [{"lecture_id": i["lecture_id"], "title": i["title"], "status": i["status"],
             "created_at": int(i["created_at"]), "topics": int(i.get("topic_count", 0)),
             "understood": done.get(i["lecture_id"], 0)} for i in alive]
