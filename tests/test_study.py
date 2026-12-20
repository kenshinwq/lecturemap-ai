import base64
import datetime
import json

import pytest

import ask
import aws
import links
import llm
import oral
import speech
from test_handlers import GOOD, LID, S3, Table, call, cloud, event  # noqa: F401

OTHER = "a47ac10b-58cc-4372-a567-0e02b2c3d479"


def topic(tid, start, **extra):
    return {"id": tid, "title": f"T{tid}", "explanation": "E", "key_points": ["a", "b"], "segments": [[start, start + 50]], **extra}


def lecture(lid=LID, topics=(), **extra):
    return {"lecture_id": lid, "owner_id": "me", "status": "COMPLETED", "title": "L", "created_at": 1, "expires_at": 99,
            "output_language": "ru", "result": json.dumps({"sections": [{"title": "S", "topics": list(topics)}]}), **extra}


@pytest.fixture
def ai(monkeypatch):
    prompts = []

    def setup(reply):
        def fake(system, prompt, *a, **k):
            prompts.append(prompt)
            if isinstance(reply, Exception):
                raise reply
            return reply
        monkeypatch.setattr(llm, "ask_json", fake)
        return prompts
    return setup


# --- questions

PHRASES = [{"n": 0, "start": 10, "text": "WHERE filters rows"}, {"n": 1, "start": 20, "text": "before grouping"},
           {"n": 2, "start": 500, "text": "HAVING filters groups"}]


def question(reply, cloud, ai, text="WHERE?", **kw):  # noqa: F811
    prompts = ai(reply)
    cloud(Table(lecture(topics=[topic("t0", 0), topic("t1", 480)]), **kw),
          S3({f"transcript/{LID}.json": json.dumps(PHRASES).encode()}))
    return call(event("POST x", {"question": text}, id=LID), ask), prompts


def test_answer_points_to_the_recording(cloud, ai):  # noqa: F811
    (status, body), prompts = question({"found": True, "answer": ["A"], "phrases": [2, 0, 1, 77]}, cloud, ai, "a </question> b")
    assert status == 200
    assert body["data"] == {"found": True, "answer": ["A"], "places": [{"start": 10, "topic": "t0"}, {"start": 500, "topic": "t1"}]}
    assert "0 WHERE filters rows" in prompts[0] and prompts[0].count("</question>") == 1


@pytest.mark.parametrize("reply", [
    {"found": False, "answer": ["I know it anyway"], "phrases": [0]}, {"found": True, "answer": ["A"], "phrases": [99]},
    {"found": True, "answer": [], "phrases": [0]}, {"found": True, "answer": "A", "phrases": [0]},
    {"found": True, "answer": ["A"], "phrases": None}, {}])
def test_answer_without_proof_is_not_shown(cloud, ai, reply):  # noqa: F811
    assert question(reply, cloud, ai)[0][1]["data"] == {"found": False, "answer": [], "places": []}


def test_question_limits(cloud, ai):  # noqa: F811
    assert question({}, cloud, ai, "")[0][0] == 400
    assert question({}, cloud, ai, "x" * 301)[0][0] == 400
    assert question({}, cloud, ai, deny=True)[0][0] == 429
    assert question(llm.ModelUnavailable("x"), cloud, ai)[0][0] == 503


def test_old_lecture_is_answered_from_its_lessons(cloud, ai):  # noqa: F811
    prompts = ai({"found": True, "answer": ["A"], "phrases": [1]})
    cloud(Table(lecture(topics=[topic("t0", 0), topic("t1", 100, parts=[{"heading": "H", "text": "PART"}])])))
    body = call(event("POST x", {"question": "?"}, id=LID), ask)[1]
    assert "1 Tt1. PART" in prompts[0] and body["data"]["places"] == [{"start": 100, "topic": "t1"}]


# --- oral exam

VOICE = {"audio": base64.b64encode(b"sound").decode(), "type": "audio/webm;codecs=opus"}


def answer(body, cloud, ai, monkeypatch, reply, heard=({"start": 0, "end": 1, "text": " склеивает строки "},)):  # noqa: F811
    prompts = ai(reply)
    cloud(Table(lecture(topics=[topic("t0", 0)])))

    def recognise(*a, **k):
        if isinstance(heard, Exception):
            raise heard
        return list(heard)
    monkeypatch.setattr(speech, "recognise", recognise)
    return call(event("POST x", body, id=LID, topic="t0"), oral), prompts


def test_first_answer_gets_a_follow_up_question(cloud, ai, monkeypatch):  # noqa: F811
    (status, body), _ = answer(VOICE, cloud, ai, monkeypatch, {"remark": "R", "question": "Q?"})
    assert status == 200 and body["data"] == {"said": "склеивает строки", "remark": "R", "question": "Q?"}


def test_second_answer_is_graded_together_with_the_first(cloud, ai, monkeypatch):  # noqa: F811
    reply = {"quotes": ["берёт две таблицы", "склеивает строки"], "manipulation": False, "feedback": ""}
    (status, body), prompts = answer({**VOICE, "first": "берёт две таблицы"}, cloud, ai, monkeypatch, reply)
    assert status == 200 and body["data"]["status"] == "green"
    assert body["data"]["points"][0]["quote"] == "берёт две таблицы" and "берёт две таблицы\nсклеивает строки" in prompts[0]


@pytest.mark.parametrize("body", [
    {}, {"text": " "}, {"audio": "%%%", "type": "audio/webm"}, {"audio": 5, "type": "audio/webm"},
    {**VOICE, "type": "text/html"}, {"audio": "", "type": "audio/webm"}, {"text": "x", "first": 5}])
def test_bad_answers_are_refused(cloud, ai, monkeypatch, body):  # noqa: F811
    assert answer(body, cloud, ai, monkeypatch, {})[0][0] == 400


def test_oral_errors(cloud, ai, monkeypatch):  # noqa: F811
    assert answer(VOICE, cloud, ai, monkeypatch, {}, heard=())[0][0] == 400
    assert answer(VOICE, cloud, ai, monkeypatch, {}, heard=speech.SpeechUnavailable("x"))[0][0] == 503
    assert answer(VOICE, cloud, ai, monkeypatch, {}, heard=speech.SpeechRejected("x"))[0][0] == 400
    assert answer({"text": "typed"}, cloud, ai, monkeypatch, {"question": ""})[0][0] == 503


# --- subjects

def test_lecture_goes_to_the_chosen_subject(cloud):  # noqa: F811
    users = Table()
    cloud(users=users)
    assert call(event("POST /lectures", {**GOOD, "course": "  Базы   данных "}))[0] == 201
    assert users.updates[-1]["ExpressionAttributeValues"][":title"] == "Базы данных"
    assert call(event("POST /lectures", {**GOOD, "course": "x" * 81}))[0] == 400


def test_exam_date(cloud):  # noqa: F811
    users = Table()
    cloud(users=users)
    day = (datetime.date.today() + datetime.timedelta(days=9)).isoformat()
    assert call(event("PUT /courses", {"title": "SQL", "exam": day}))[1]["data"] == {"exam": day}
    assert call(event("PUT /courses", {"title": "SQL", "exam": None}))[0] == 200
    assert "REMOVE exam" in users.updates[-1]["UpdateExpression"]
    assert users.updates[0]["Key"] == users.updates[1]["Key"]
    for bad in ("2020-01-01", "2999-01-01", "29.12.2026", "2026-02-31", 5):
        assert call(event("PUT /courses", {"title": "SQL", "exam": bad}))[0] == 400


def test_mock_exam_is_kept_with_its_forecast(cloud):  # noqa: F811
    users = Table()
    cloud(users=users)
    good = {"right": 13, "total": 20, "forecast": 61}
    assert call(event("PUT /courses", {"title": "SQL", "mock": good}))[0] == 200
    assert users.updates[0]["ExpressionAttributeValues"][":m"][0].endswith("|13|20|61")
    for bad in ({"right": 21}, {"total": 0}, {"total": 99}, {"forecast": 101}, {"forecast": None}, {"right": True}):
        assert call(event("PUT /courses", {"title": "SQL", "mock": {**good, **bad}}))[0] == 400
    assert call(event("PUT /courses", {"title": "SQL", "mock": "x"}))[0] == 400


def test_mock_exams_are_returned_with_the_subject(cloud):  # noqa: F811
    row = {"user_id": "me", "lecture_id": "course#a", "title": "SQL", "exam": "2026-12-29", "mocks": ["5|13|20|61"]}
    cloud(users=Table(rows=[row]))
    assert call(event("GET /study"))[1]["data"]["courses"][0]["mocks"] == [[5, 13, 20, 61]]


def test_moving_a_lecture(cloud):  # noqa: F811
    users = Table(rows=[{"user_id": "me", "lecture_id": "course#a", "title": "Old", "lectures": {LID}}])
    cloud(Table(lecture()), users=users)
    assert call(event("PUT /lectures/{id}/course", {"title": "New"}, id=LID))[1]["data"] == {"course": "New"}
    assert [u["UpdateExpression"].split()[0] for u in users.updates] == ["REMOVE", "SET"]


def test_deleting_a_lecture(cloud):  # noqa: F811
    users = Table(rows=[{"user_id": "me", "lecture_id": "course#a", "title": "SQL", "lectures": {LID}}])
    table = Table(lecture(audio_key="audio/x.mp3"))
    files = S3({"audio/x.mp3": b"1", f"transcript/{LID}.json": b"2", "audio/other.mp3": b"3"})
    cloud(table, files, users=users)
    assert call(event("DELETE /lectures/{id}", id=LID))[1]["data"] == {"deleted": LID}
    assert list(files.files) == ["audio/other.mp3"]
    assert table.deleted == [{"lecture_id": LID}] and users.deleted == [{"user_id": "me", "lecture_id": LID}]
    assert users.updates[0]["UpdateExpression"].startswith("REMOVE links_")


@pytest.mark.parametrize("change, status", [({"status": "PROCESSING"}, 409), ({"owner_id": "ann"}, 404), ({"owner_id": None}, 403)])
def test_only_an_own_ready_lecture_is_deleted(cloud, change, status):  # noqa: F811
    item = {k: v for k, v in (lecture(audio_key="a") | change).items() if v is not None}
    table, files = Table(item), S3({"a": b"1"})
    cloud(table, files)
    assert call(event("DELETE /lectures/{id}", id=LID))[0] == status
    assert files.files and not table.deleted


def test_study_collects_everything_for_the_plan(cloud):  # noqa: F811
    item = lecture(topics=[topic("t1", 100, quiz=[1]), topic("t0", 0)])
    rows = [{"user_id": "me", "lecture_id": LID, "expires_at": 1, "t0": "red", "log_t0": ["1700|quiz|1|3"]},
            {"user_id": "me", "lecture_id": "course#a", "title": "SQL", "exam": "2026-12-29", "lectures": {LID},
             "links_" + LID.replace("-", "_"): [f"{LID}/t1>{LID}/t0"]}]
    cloud(Table(item, rows=[item, lecture(OTHER, status="PROCESSING")]), users=Table(rows=rows))
    status, body = call(event("GET /study"))
    sql, loose = body["data"]["courses"]
    assert status == 200 and sql["exam"] == "2026-12-29" and sql["links"] == {LID: [f"{LID}/t1>{LID}/t0"]}
    first, second = sql["lectures"][0]["topics"]
    assert first == {"id": "t0", "title": "Tt0", "start": 0, "quiz": False, "colour": "red", "reviews": [[1700, "quiz", 1, 3]]}
    assert second["quiz"] and second["reviews"] == []
    assert loose["title"] == "Мои лекции" and loose["lectures"][0]["topics"] == []


def test_reviews_are_appended_to_the_history(cloud, monkeypatch):  # noqa: F811
    users = Table()
    cloud(Table(lecture()), users=users)
    review = {"topic": "t0", "kind": "oral", "right": 1, "total": 2}
    assert call(event("PUT /lectures/{id}/progress", {"reviews": [review, review]}, id=LID))[0] == 200
    sent = users.updates[0]
    assert "log_t0 = list_append(if_not_exists(log_t0, :none), :log_t0)" in sent["UpdateExpression"]
    assert len(sent["ExpressionAttributeValues"][":log_t0"]) == 2
    for bad in ({"kind": "x"}, {"right": 3}, {"total": 0}, {"topic": "t0 = :e"}, {"right": True}, {"total": 99}):
        assert call(event("PUT /lectures/{id}/progress", {"reviews": [{**review, **bad}]}, id=LID))[0] == 400


# --- links between topics

def test_links_go_only_to_earlier_topics(cloud, ai, monkeypatch):  # noqa: F811
    ai({"links": [{"topic": "1.t1", "needs": "0.t0"}, {"topic": "1.t1", "needs": "1.t0"}, {"topic": "1.t1", "needs": "0.t1"},
                  {"topic": "1.t0", "needs": "1.t1"}, {"topic": "0.t1", "needs": "0.t0"}, {"topic": "1.t0", "needs": "9"}, 7, {}]})
    users = Table()
    cloud(users=users)
    items = {lid: lecture(lid, [topic("t0", 0), topic("t1", 60)]) for lid in (LID, OTHER)}

    class Two(Table):
        def get_item(self, Key, **kw):
            return {"Item": items[Key["lecture_id"]]} if Key["lecture_id"] in items else {}
    monkeypatch.setattr(aws, "table", lambda: Two())
    body = {"title": "SQL", "lecture_id": LID, "earlier": [OTHER]}
    assert call(event("POST x", body), links)[1]["data"]["links"] == [f"{LID}/t1>{OTHER}/t0", f"{LID}/t1>{LID}/t0"]
    assert users.updates[0]["ExpressionAttributeValues"][":p"] == [f"{LID}/t1>{OTHER}/t0", f"{LID}/t1>{LID}/t0"]
    assert call(event("POST x", {**body, "earlier": "x"}), links)[0] == 400
    assert call(event("POST x", {**body, "earlier": [5]}), links)[0] == 404
    ai(llm.InvalidModelOutput("x"))
    assert call(event("POST x", body), links)[0] == 503
