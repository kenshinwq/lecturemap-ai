import io
import json
from types import SimpleNamespace

import pytest
from botocore.exceptions import ClientError

import analyze
import api
import aws
import examiner
import llm
import merge
import prepare

CTX = SimpleNamespace(aws_request_id="r")
LID = "f47ac10b-58cc-4372-a567-0e02b2c3d479"


class Table:
    def __init__(self, item=None, deny=False, rows=()):
        self.deleted = []
        self.item, self.deny, self.rows, self.puts, self.updates = item, deny, list(rows), [], []

    def query(self, **kw):
        return {"Items": self.rows}

    def put_item(self, Item, **kw):
        self.puts.append(Item)

    def delete_item(self, Key):
        self.deleted.append(Key)

    def get_item(self, Key, **kw):
        return {"Item": self.item} if self.item else {}

    def update_item(self, **kw):
        if self.deny:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        self.updates.append(kw)


class S3:
    def __init__(self, files=None):
        self.files = dict(files or {})

    def generate_presigned_post(self, **kw):
        return {"url": "https://s3", "fields": {"key": kw["Key"]}, "_": kw}

    def generate_presigned_url(self, op, Params, ExpiresIn):
        return "https://s3/" + Params["Key"]

    def get_object(self, Bucket, Key):
        if Key not in self.files:
            raise ClientError({"Error": {"Code": "AccessDenied"}}, "GetObject")
        return {"Body": io.BytesIO(self.files[Key])}

    def delete_object(self, Bucket, Key):
        self.files.pop(Key, None)

    def put_object(self, Bucket, Key, Body, **kw):
        self.files[Key] = Body


@pytest.fixture
def cloud(monkeypatch):
    def setup(table=None, s3=None, users=None):
        t, s = table or Table(), s3 or S3()
        u = users or Table()
        monkeypatch.setattr(aws, "users", lambda: u)
        monkeypatch.setattr(aws, "table", lambda: t)
        monkeypatch.setattr(aws, "s3", lambda: s)
        return t, s
    return setup


def event(route, body=None, user="me", **params):
    claims = {"authorizer": {"jwt": {"claims": {"sub": user}}}} if user else {}
    return {"routeKey": route, "requestContext": claims, "pathParameters": params,
            "body": json.dumps(body) if body is not None else None}


GOOD = {"title": "SQL", "lecture_language": "en", "output_language": "ru",
        "audio": {"type": "audio/mpeg", "size": 1000},
        "slides": {"type": "application/pdf", "size": 1000}}


def call(e, module=api):
    r = module.handler(e, CTX)
    return r["statusCode"], json.loads(r["body"])


def test_create_returns_two_limited_uploads(cloud):
    table, _ = cloud()
    status, body = call(event("POST /lectures", GOOD))
    assert status == 201 and body["success"]
    d = body["data"]
    assert d["uploads"]["audio"]["fields"]["key"] == f"audio/{d['lecture_id']}/lecture.mp3"
    assert ["content-length-range", 1, api.MAX_AUDIO] in d["uploads"]["audio"]["_"]["Conditions"]
    assert table.puts[0]["status"] == "UPLOADING" and table.puts[0]["has_slides"]


@pytest.mark.parametrize("patch", [
    {"title": ""}, {"title": "x" * 200}, {"lecture_language": "en-US"}, {"output_language": 5},
    {"audio": None}, {"audio": {"type": "video/mp4", "size": 1}},
    {"audio": {"type": "audio/mpeg", "size": 10 ** 12}}, {"audio": {"type": "audio/mpeg", "size": True}},
    {"audio": {"type": ["x"], "size": 1}}, {"slides": {"type": "text/html", "size": 1}},
    {"output_language": ["ru"]}])
def test_create_validates(cloud, patch):
    table, _ = cloud()
    assert call(event("POST /lectures", {**GOOD, **patch}))[0] == 400
    assert table.puts == []


def test_bad_json_and_unknown_route(cloud):
    cloud()
    assert call({**event("POST /lectures"), "body": "{"})[0] == 400
    assert call(event("POST /lectures", [1]))[0] == 400
    assert call(event("GET /nope"))[0] == 404


DONE = {"lecture_id": LID, "status": "COMPLETED", "title": "T", "audio_key": "audio/x.mp3",
        "audio_until": 9999999999, "result": json.dumps({"sections": []})}


def test_get_completed(cloud):
    cloud(Table(DONE))
    status, body = call(event("GET /lectures/{id}", id=LID))
    assert status == 200 and body["data"]["audio_url"].endswith("audio/x.mp3")
    assert body["data"]["map"] == {"sections": []}


def test_get_other_states(cloud):
    cloud(Table({**DONE, "audio_until": 1}))
    assert call(event("GET /lectures/{id}", id=LID))[1]["data"]["audio_url"] is None
    cloud(Table({**DONE, "status": "PROCESSING", "stage": "speech"}))
    assert call(event("GET /lectures/{id}", id=LID))[1]["data"]["stage"] == "speech"
    assert "map" not in call(event("GET /lectures/{id}", id=LID))[1]["data"]
    cloud(Table())
    assert call(event("GET /lectures/{id}", id=LID))[0] == 404
    assert call(event("GET /lectures/{id}", id="../x"))[0] == 404


def test_unexpected_error_is_not_leaked(monkeypatch):
    monkeypatch.setattr(aws, "table", lambda: 1 / 0)
    status, body = call(event("GET /lectures/{id}", id=LID))
    assert status == 500 and "division" not in json.dumps(body)


TOPIC = {"id": "t0", "title": "T", "explanation": "E", "key_points": ["a", "b"]}
LECTURE = {"lecture_id": LID, "status": "COMPLETED", "output_language": "ru",
           "result": json.dumps({"sections": [{"topics": [TOPIC]}]})}


def ask(cloud, monkeypatch, reply, answer="мой ответ", table=None, topic="t0"):
    cloud(table or Table(LECTURE))

    def fake(*a, **k):
        if isinstance(reply, Exception):
            raise reply
        return reply
    monkeypatch.setattr(llm, "ask_json", fake)
    return call(event("POST x", {"answer": answer}, id=LID, topic=topic), examiner)


def test_examiner_grades(cloud, monkeypatch):
    status, body = ask(cloud, monkeypatch, {"quotes": ["мой ответ", ""], "manipulation": False, "feedback": "ok"})
    assert status == 200 and body["data"]["status"] == "yellow"
    assert body["data"]["points"] == [{"text": "a", "covered": True, "quote": "мой ответ"},
                                      {"text": "b", "covered": False, "quote": ""}]


def test_examiner_limits_and_errors(cloud, monkeypatch):
    assert ask(cloud, monkeypatch, {}, answer=" ")[0] == 400
    assert ask(cloud, monkeypatch, {}, answer="x" * 5000)[0] == 400
    assert ask(cloud, monkeypatch, {}, topic="zz")[0] == 404
    assert ask(cloud, monkeypatch, {}, table=Table())[0] == 404
    assert ask(cloud, monkeypatch, {}, table=Table(LECTURE, deny=True))[0] == 429
    assert ask(cloud, monkeypatch, llm.ModelUnavailable("x"))[0] == 503
    assert ask(cloud, monkeypatch, llm.InvalidModelOutput("x"))[0] == 503


def test_pipeline_end_to_end(cloud, monkeypatch):
    segments = [{"start": i * 5, "end": i * 5 + 4, "text": f"w{i}."} for i in range(6)]
    s3 = S3({f"work/{LID}/speech-0.json": json.dumps(segments[:3]).encode(),
             f"work/{LID}/speech-1.json": json.dumps(segments[3:]).encode(),
             f"slides/{LID}/slides.pdf": b"broken pdf"})
    cloud(Table({"lecture_id": LID, "has_slides": True}), s3)
    base = {"lecture_id": LID, "output_language": "ru"}
    chunks = prepare.handler({**base, "part_count": 2}, CTX)["chunks"]
    assert chunks == [{**base, "index": 0}]
    assert len(json.loads(s3.files[f"transcript/{LID}.json"])) == 6
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: {"topics": [
        {"title": "T", "explanation": "E", "example": "X", "common_mistake": "M",
         "key_points": [{"text": "k", "phrase": 1}], "example_phrase": 1, "first_phrase": 1, "last_phrase": 2}]})
    assert [analyze.handler(c, CTX) for c in chunks] == [{"topics": 1}]
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: {
        "title": "Лекция", "sections": [{"title": "S", "topics": ["t0"]}]})
    assert merge.handler({**base, "chunk_count": 1}, CTX)["jobs"] == [{**base, "topic_id": "t0"}]
    got = json.loads(s3.files[f"work/{LID}/map.json"])
    assert got["duration"] == 29
    assert got["sections"][0]["topics"][0]["start"] == 5


def test_merge_without_topics_fails(cloud):
    cloud(s3=S3({f"work/{LID}/topics-0.json": b"[]"}))
    with pytest.raises(merge.NoTopics):
        merge.handler({"lecture_id": LID, "output_language": "ru", "chunk_count": 1}, CTX)
