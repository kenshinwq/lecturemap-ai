import json

import pytest

import aws
import finish
import lesson
import lessons
import llm
import merge
from test_handlers import CTX, LID, S3, Table, call, cloud, event  # noqa: F401

PART = {"heading": "H", "text": "T", "phrase": 1}
QUESTION = {"question": "Q?", "options": ["right", "b", "c", "d"], "answer": 0, "why": "W", "phrase": 1}


def reply(**kw):
    return {"parts": [PART], "quiz": [QUESTION], **kw}


def test_lesson_keeps_the_right_answer_after_shuffling():
    quiz = lessons.questions(reply(), {1})
    assert quiz[0]["options"][quiz[0]["answer"]] == "right"
    assert sorted(quiz[0]["options"]) == ["b", "c", "d", "right"]


def test_right_answers_do_not_share_one_place():
    many = [{**QUESTION, "question": f"Q{i}?"} for i in range(40)]
    places = {lessons.questions(reply(quiz=[q]), {1})[0]["answer"] for q in many}
    assert places == {0, 1, 2, 3}


@pytest.mark.parametrize("bad", [
    {"phrase": 9}, {"answer": 4}, {"answer": True}, {"options": ["a", "A ", "b", "c"]},
    {"options": ["a", "b"]}, {"options": ["a", "b", "c", 4]}, {"question": ""}, {"options": None}])
def test_bad_questions_are_dropped(bad):
    assert lessons.questions(reply(quiz=[{**QUESTION, **bad}]), {1}) == []


def test_questions_about_different_points_go_first():
    many = [{**QUESTION, "question": f"Q{i}", "point": p} for i, p in enumerate([0, 0, 1, 1, 2, None])]
    got = lessons.questions(reply(quiz=[*many, {**QUESTION, "question": "q0"}]), {1})
    assert [q["question"] for q in got] == ["Q0", "Q2", "Q4", "Q5", "Q1", "Q3"]


def test_lesson_without_evidence_is_an_error():
    for bad in ({"parts": [{**PART, "phrase": 5}]}, {"parts": []}, {"parts": None}):
        with pytest.raises(llm.InvalidModelOutput):
            lessons.parts(reply(**bad), {1})


def test_source_takes_only_the_place_of_the_topic():
    phrases = [{"n": i, "start": i * 100, "end": i * 100 + 5, "text": str(i)} for i in range(10)]
    got = lessons.source({"segments": [[300, 305], [700, 705]]}, phrases)
    assert [p["n"] for p in got] == [3, 7]


def test_lesson_step_and_finish(cloud, monkeypatch):  # noqa: F811
    topic = {"id": "t0", "title": "T", "explanation": "E", "key_points": ["k"]}
    other = {**topic, "id": "t1"}
    table, _ = cloud(Table(), S3({
        f"work/{LID}/source-t0.json": json.dumps({"topic": topic, "phrases": [{"n": 1, "text": "said"}]}).encode(),
        f"work/{LID}/map.json": json.dumps({"title": "L", "sections": [{"title": "S", "topics": [topic, other]}]}).encode()}))
    right = lessons.questions(reply(), {1})[0]["answer"]
    answers = iter([reply(), reply(), {"checks": [{"id": 0, "correct": [right], "sound": True}]}])
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: next(answers))
    done = lesson.handler({"lecture_id": LID, "output_language": "ru", "topic_id": "t0"}, CTX)
    assert done == {"id": "t0"}
    # t1 failed: its step returned an empty id, and the lecture is still saved.
    assert finish.handler({"lecture_id": LID, "lessons": [done, {"id": ""}]}, CTX) == {"lessons": 1}
    saved = table.updates[0]["ExpressionAttributeValues"]
    first, second = aws.unpack(saved[":r"])["sections"][0]["topics"]
    assert saved[":s"] == "COMPLETED" and saved[":n"] == 2
    assert first["parts"] == [{"heading": "H", "text": "T"}] and len(first["quiz"]) == 1
    assert "quiz" not in second


@pytest.mark.parametrize("checks", [
    None, [], ["x"], [{"id": 0, "correct": [1], "sound": True}], [{"id": 0, "correct": [1, 2], "sound": True}],
    [{"id": 0, "correct": [2], "sound": False}], [{"id": 1, "correct": [2], "sound": True}]])
def test_disputed_questions_are_dropped(checks):
    assert lessons.agreed([{"question": "Q", "answer": 2}], checks) == []


def test_old_and_new_results_are_readable():
    class Binary:
        def __init__(self, value):
            self.value = value
    assert aws.unpack(json.dumps({"a": 1})) == {"a": 1}
    assert aws.unpack(Binary(aws.pack({"a": "ә"}))) == {"a": "ә"}


def test_merge_returns_a_job_for_each_topic(cloud, monkeypatch):  # noqa: F811
    topic = {"title": "T", "explanation": "E", "example": "", "common_mistake": "", "key_points": ["k"], "start": 0, "end": 5}
    _, s3 = cloud(s3=S3({f"work/{LID}/topics-0.json": json.dumps([topic]).encode(),
                         f"work/{LID}/chunk-0.json": json.dumps([{"n": 0, "start": 0, "end": 5, "text": "x"}]).encode(),
                         f"work/{LID}/meta.json": json.dumps({"duration": 5, "pages": None}).encode()}))
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: {"title": "L", "sections": []})
    base = {"lecture_id": LID, "output_language": "ru"}
    assert merge.handler({**base, "chunk_count": 1}, CTX) == {"jobs": [{**base, "topic_id": "t0"}]}
    assert json.loads(s3.files[f"work/{LID}/source-t0.json"])["phrases"][0]["text"] == "x"
