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
KINDS = ("quiz", "text", "oral", "self")
MAX_TOPICS, MAX_LECTURES, MAX_ATTEMPTS, MAX_REVIEWS, MAX_POINTS = 200, 50, 300, 50, 20
HOUR, DAY = 3600, 86400


def user_id(event):
    try:
        return event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]
    except (KeyError, TypeError):
        raise UserError(401, "Войди в аккаунт.") from None


def own_lecture(event):
    user = user_id(event)
    item = aws.table().get_item(Key={"lecture_id": lecture_id(event)}).get("Item")
    # Lectures made before accounts have no owner. They expire by themselves.
    if not item or item.get("owner_id", user) != user:
        raise UserError(404, "Лекция не найдена.")
    return item


def ready_lecture(event):
    item = own_lecture(event)
    if item["status"] != "COMPLETED":
        raise UserError(404, "Лекция не найдена.")
    return item


def spend_attempt(lid):
    """Every AI request about a lecture is counted, so one account cannot spend the whole budget."""
    try:
        aws.table().update_item(
            Key={"lecture_id": lid}, UpdateExpression="ADD attempts :one",
            ConditionExpression="attempts < :max",
            ExpressionAttributeValues={":one": 1, ":max": MAX_ATTEMPTS})
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise UserError(429, "Лимит запросов к AI для этой лекции исчерпан.") from None
        raise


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
    if (not isinstance(value, dict) or len(value) > MAX_TOPICS
            or not all(TOPIC.fullmatch(t) and c in COLOURS for t, c in value.items())):
        raise UserError(400, "Некорректный прогресс.")
    return value


def _is_review(r):
    return (isinstance(r, dict) and isinstance(r.get("topic"), str) and TOPIC.fullmatch(r["topic"])
            and r.get("kind") in KINDS and type(r.get("total")) is int and type(r.get("right")) is int
            and 0 <= r["right"] <= r["total"] and 0 < r["total"] <= MAX_POINTS)


def check_reviews(value):
    if not isinstance(value, list) or len(value) > MAX_REVIEWS or not all(_is_review(r) for r in value):
        raise UserError(400, "Некорректный прогресс.")
    return value


def colours(row):
    return {k: v for k, v in row.items() if TOPIC.fullmatch(k)}


def reviews(row):
    """The history of answers: topic -> [[time, kind, right, total], ...]. The memory model is computed from it."""
    def parse(text):
        at, kind, right, total = text.split("|")
        return [int(at), kind, int(right), int(total)]
    return {k.removeprefix("log_"): [parse(x) for x in v] for k, v in row.items() if k.startswith("log_")}


def progress(user, lid):
    row = aws.users().get_item(Key={"user_id": user, "lecture_id": lid}).get("Item") or {}
    return {"progress": colours(row), "reviews": reviews(row)}


def save_progress(user, item, new_colours, new_reviews):
    # Every topic is its own attribute, so two devices never overwrite each other's topics.
    now, topics = int(time.time()), sorted({r["topic"] for r in new_reviews})
    sets = ["expires_at = :e", *[f"{t} = :{t}" for t in new_colours],
            *[f"log_{t} = list_append(if_not_exists(log_{t}, :none), :log_{t})" for t in topics]]
    logs = {f":log_{t}": [f"{now}|{r['kind']}|{r['right']}|{r['total']}" for r in new_reviews if r["topic"] == t]
            for t in topics}
    aws.users().update_item(
        Key={"user_id": user, "lecture_id": item["lecture_id"]}, UpdateExpression="SET " + ", ".join(sets),
        ExpressionAttributeValues={":e": item["expires_at"], **{f":{t}": c for t, c in new_colours.items()},
                                   **logs, **({":none": []} if topics else {})})


def rows(user):
    query, found = {"KeyConditionExpression": Key("user_id").eq(user)}, []
    while True:
        page = aws.users().query(**query)
        found = [*found, *page["Items"]]
        if "LastEvaluatedKey" not in page:
            return found
        query = {**query, "ExclusiveStartKey": page["LastEvaluatedKey"]}


def lectures(user):
    found = aws.table().query(IndexName="by-owner", KeyConditionExpression=Key("owner_id").eq(user),
                              ScanIndexForward=False, Limit=MAX_LECTURES)["Items"]
    mine = rows(user)
    done = {r["lecture_id"]: sum(c == "green" for c in colours(r).values()) for r in mine}
    subject = {lid: r["title"] for r in mine for lid in r.get("lectures", ())}
    # An upload that never arrived is not a lecture.
    alive = [i for i in found if i["status"] != "UPLOADING" or int(i["created_at"]) > time.time() - HOUR]
    return [{"lecture_id": i["lecture_id"], "title": i["title"], "status": i["status"],
             "created_at": int(i["created_at"]), "topics": int(i.get("topic_count", 0)),
             "understood": done.get(i["lecture_id"], 0), "course": subject.get(i["lecture_id"])} for i in alive]
