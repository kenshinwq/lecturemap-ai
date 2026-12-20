"""Subjects of one student: which lectures belong together, the exam date and links between topics."""
import datetime
import hashlib
import re
import time

import aws
import users
from web import UserError, body

DEFAULT = "Мои лекции"
PREFIX = "course#"
YEAR = 366 * users.DAY
MAX_MOCK, SHOWN_MOCKS = 40, 20
DATE = re.compile(r"\d{4}-\d\d-\d\d")


def clean_title(value):
    title = " ".join(value.split()) if isinstance(value, str) else ""
    if not 0 < len(title) <= 80:
        raise UserError(400, "Предмет: от 1 до 80 символов.")
    return title


def key(user, title):
    """The same name is always the same subject, so a double click cannot create two."""
    return {"user_id": user, "lecture_id": PREFIX + hashlib.sha256(title.lower().encode()).hexdigest()[:24]}


def _change(user, title, expression, values):
    aws.users().update_item(
        Key=key(user, title), UpdateExpression=f"SET title = :title, expires_at = :e{expression}",
        ExpressionAttributeValues={":title": title, ":e": int(time.time()) + YEAR, **values})


def add_lecture(user, title, lid):
    _change(user, title, " ADD lectures :l", {":l": {lid}})


def save_links(user, title, lid, pairs):
    _change(user, title, f", {links_name(lid)} = :p", {":p": pairs})


def links_name(lid):
    return "links_" + lid.replace("-", "_")


def change(event):
    """PUT /courses: the date of the exam, or the result of a mock exam."""
    user, data = users.user_id(event), body(event)
    title = clean_title(data.get("title"))
    return save_mock(user, title, data["mock"]) if "mock" in data else set_exam(user, title, data.get("exam"))


def save_mock(user, title, mock):
    """The result is kept next to the forecast made before it, so the student sees whether to trust the forecast."""
    values = [mock.get(k) for k in ("right", "total", "forecast")] if isinstance(mock, dict) else []
    if not (values and all(type(v) is int for v in values)
            and 0 <= values[0] <= values[1] and 0 < values[1] <= MAX_MOCK and 0 <= values[2] <= 100):
        raise UserError(400, "Некорректный результат.")
    _change(user, title, ", mocks = list_append(if_not_exists(mocks, :none), :m)",
            {":none": [], ":m": ["|".join(map(str, (int(time.time()), *values)))]})
    return 200, {"saved": 1}


def set_exam(user, title, exam):
    if exam is None:
        _change(user, title, " REMOVE exam", {})
        return 200, {"exam": None}
    try:
        if not isinstance(exam, str) or not DATE.fullmatch(exam):
            raise ValueError
        day = datetime.date.fromisoformat(exam)
    except ValueError:
        raise UserError(400, "Некорректная дата.") from None
    if not datetime.timedelta(days=-1) <= day - datetime.date.today() <= datetime.timedelta(days=365):
        raise UserError(400, "Дата экзамена: от сегодня до года вперёд.")
    _change(user, title, ", exam = :x", {":x": exam})
    return 200, {"exam": exam}


def forget(user, lid):
    """Takes the lecture and its links out of every subject."""
    for row in users.rows(user):
        if row["lecture_id"].startswith(PREFIX) and lid in row.get("lectures", ()):
            aws.users().update_item(
                Key={"user_id": user, "lecture_id": row["lecture_id"]},
                UpdateExpression=f"REMOVE {links_name(lid)} DELETE lectures :l",
                ExpressionAttributeValues={":l": {lid}})


def move(event):
    user, title = users.user_id(event), clean_title(body(event).get("title"))
    item = users.own_lecture(event)
    lid = item["lecture_id"]
    forget(user, lid)
    add_lecture(user, title, lid)
    return 200, {"course": title}


def _topics(lecture, row):
    if lecture["status"] != "COMPLETED":
        return []
    item = aws.table().get_item(Key={"lecture_id": lecture["lecture_id"]}, ProjectionExpression="#r",
                                ExpressionAttributeNames={"#r": "result"}).get("Item")
    if not item:
        return []
    colours, reviews = users.colours(row), users.reviews(row)
    found = [t for s in aws.unpack(item["result"])["sections"] for t in s["topics"]]
    return [{"id": t["id"], "title": t["title"], "start": t["segments"][0][0], "quiz": bool(t.get("quiz")),
             "colour": colours.get(t["id"]), "reviews": reviews.get(t["id"], [])}
            for t in sorted(found, key=lambda t: t["segments"][0][0])]


def study(event):
    """Everything the plan, the course map and the memory screen need, without the lesson texts."""
    user = users.user_id(event)
    rows = {r["lecture_id"]: r for r in users.rows(user)}
    courses = [r for k, r in rows.items() if k.startswith(PREFIX)]
    lectures = sorted(users.lectures(user), key=lambda x: x["created_at"])
    placed = {lid for c in courses for lid in c.get("lectures", ())}
    loose = {x["lecture_id"] for x in lectures} - placed
    if loose and not any(c["title"] == DEFAULT for c in courses):
        courses = [*courses, {"title": DEFAULT}]

    def view(course):
        members = set(course.get("lectures", ())) | (loose if course["title"] == DEFAULT else set())
        own = [x for x in lectures if x["lecture_id"] in members]
        return {"title": course["title"], "exam": course.get("exam"),
                "mocks": [[int(x) for x in m.split("|")] for m in course.get("mocks", [])[-SHOWN_MOCKS:]],
                "links": {x["lecture_id"]: course[links_name(x["lecture_id"])] for x in own
                          if links_name(x["lecture_id"]) in course},
                "lectures": [{**x, "topics": _topics(x, rows.get(x["lecture_id"], {}))} for x in own]}
    return 200, {"now": int(time.time()), "courses": [v for v in map(view, courses) if v["lectures"] or v["exam"]]}
