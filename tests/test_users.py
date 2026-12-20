import json
import time

import pytest
from botocore.exceptions import ClientError

import aws
import examiner
from test_handlers import DONE, GOOD, LECTURE, LID, Table, call, cloud, event  # noqa: F401

ANSWER = {"answer": "x"}
MINE = {**DONE, "owner_id": "me", "expires_at": 99}


def test_lecture_remembers_its_owner(cloud):  # noqa: F811
    users = Table()
    table, _ = cloud(users=users)
    assert call(event("POST /lectures", GOOD, user="ann"))[0] == 201
    assert table.puts[0]["owner_id"] == "ann"
    assert [u["Key"]["user_id"] for u in users.updates] == ["ann", "everyone", "ann"]
    assert len(users.updates[2]["ExpressionAttributeValues"][":l"]) == 1  # added to the default subject


def test_daily_limit(cloud):  # noqa: F811
    table, _ = cloud(users=Table(deny=True))
    assert call(event("POST /lectures", GOOD))[0] == 429
    assert table.puts == []


def test_database_failure_is_not_a_limit(cloud, monkeypatch):  # noqa: F811
    cloud()

    class Broken:
        def update_item(self, **kw):
            raise ClientError({"Error": {"Code": "InternalServerError"}}, "UpdateItem")
    monkeypatch.setattr(aws, "users", lambda: Broken())
    assert call(event("POST /lectures", GOOD))[0] == 500


@pytest.mark.parametrize("route, body", [
    ("GET /lectures", None), ("POST /lectures", GOOD), ("GET /lectures/{id}", None),
    ("PUT /lectures/{id}/progress", {"topics": {"t0": "green"}})])
def test_everything_needs_an_account(cloud, route, body):  # noqa: F811
    cloud(Table(MINE))
    assert call(event(route, body, user=None, id=LID))[0] == 401


def test_someone_elses_lecture_is_hidden(cloud):  # noqa: F811
    users = Table()
    cloud(Table({**MINE, "owner_id": "other"}), users=users)
    assert call(event("GET /lectures/{id}", id=LID))[0] == 404
    assert call(event("PUT /lectures/{id}/progress", {"topics": {"t0": "green"}}, id=LID))[0] == 404
    assert users.updates == []
    cloud(Table({**LECTURE, "owner_id": "other"}))
    assert call(event("POST x", ANSWER, id=LID, topic="t0"), examiner)[0] == 404
    assert call(event("POST x", ANSWER, user=None, id=LID, topic="t0"), examiner)[0] == 401


def test_progress_is_returned_with_the_lecture(cloud):  # noqa: F811
    cloud(Table(MINE), users=Table({"user_id": "me", "lecture_id": LID, "expires_at": 1, "t0": "green", "t12": "red",
                                          "log_t0": ["100|quiz|5|5"]}))
    data = call(event("GET /lectures/{id}", id=LID))[1]["data"]
    assert data["progress"] == {"t0": "green", "t12": "red"}
    assert data["reviews"] == {"t0": [[100, "quiz", 5, 5]]}


def test_progress_is_saved_for_this_student(cloud):  # noqa: F811
    users = Table()
    cloud(Table(MINE), users=users)
    assert call(event("PUT /lectures/{id}/progress", {"topics": {"t0": "green", "t1": "red"}}, id=LID))[0] == 200
    assert users.updates[0]["Key"] == {"user_id": "me", "lecture_id": LID}
    assert users.updates[0]["UpdateExpression"] == "SET expires_at = :e, t0 = :t0, t1 = :t1"
    assert users.updates[0]["ExpressionAttributeValues"] == {":e": 99, ":t0": "green", ":t1": "red"}


@pytest.mark.parametrize("topics", [
    None, [], {}, {"t0": "blue"}, {"t0": ["green"]}, {"user_id": "green"}, {"t0 = :e REMOVE x": "green"},
    {"t0 ": "green"}, {f"t{i}": "red" for i in range(201)}])
def test_bad_progress_is_refused(cloud, topics):  # noqa: F811
    users = Table()
    cloud(Table(MINE), users=users)
    assert call(event("PUT /lectures/{id}/progress", {"topics": topics}, id=LID))[0] == 400
    assert users.updates == []


def test_my_lectures(cloud):  # noqa: F811
    now = int(time.time())
    row = {"title": "SQL", "status": "COMPLETED", "created_at": now, "topic_count": 3}
    lectures = [{**row, "lecture_id": "a"}, {"lecture_id": "b", "title": "New", "status": "PROCESSING", "created_at": now},
                {**row, "lecture_id": "c", "status": "UPLOADING", "created_at": now - 7200}]
    progress = [{"user_id": "me", "lecture_id": "a", "t0": "green", "t1": "red"},
                {"user_id": "me", "lecture_id": "uploads#2026-12-08", "uploads": 2}]
    cloud(Table(rows=lectures), users=Table(rows=progress))
    status, body = call(event("GET /lectures"))
    got = body["data"]["lectures"]
    assert status == 200 and [x["lecture_id"] for x in got] == ["a", "b"]
    assert (got[0]["topics"], got[0]["understood"]) == (3, 1) and (got[1]["topics"], got[1]["understood"]) == (0, 0)
    assert "owner_id" not in json.dumps(got)
