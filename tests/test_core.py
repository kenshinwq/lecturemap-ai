import io

import pytest
from botocore.exceptions import ClientError
from pypdf import PdfWriter

import grading
import llm
import slides
import topics
import transcript


def seg(start, text, **kw):
    return {"start": start, "end": start + 2.0, "text": text, **kw}


def test_phrases_are_numbered_and_keep_time():
    got = transcript.to_phrases([seg(1.5, " Hello world. "), seg(4.0, "  "), seg(600.2, "Next")])
    assert got == [{"n": 0, "start": 1.5, "end": 3.5, "text": "Hello world."},
                   {"n": 1, "start": 600.2, "end": 602.2, "text": "Next"}]


def test_invented_text_in_silence_is_dropped():
    silence = {"no_speech_prob": 0.9, "avg_logprob": -1.4}
    assert len(transcript.to_phrases([seg(0, "Thanks for watching!", **silence), seg(5, "SQL")])) == 1
    with pytest.raises(transcript.EmptyTranscript):
        transcript.to_phrases([seg(0, "x", **silence)])


def test_chunks_cover_everything_without_overlap():
    phrases = [{"n": i, "start": i, "end": i + 1, "text": "x" * 100} for i in range(25)]
    chunks = transcript.to_chunks(phrases, 1000)
    assert [p["n"] for c in chunks for p in c] == list(range(25))
    assert all(sum(len(p["text"]) for p in c) <= 1000 for c in chunks)


PHRASES = [{"n": i, "start": i * 10.0, "end": i * 10.0 + 9, "text": f"p{i}"} for i in range(20, 30)]


def topic(**kw):
    return {"title": "T", "explanation": "E", "example": "X", "common_mistake": "M",
            "key_points": [{"text": "a", "phrase": 21}, {"text": "b", "phrase": 22}],
            "example_phrase": 22, "first_phrase": 21, "last_phrase": 23, **kw}


def test_seconds_come_from_phrases_not_from_model():
    got = topics.clean([topic(start="99:99")], PHRASES)
    assert got[0]["start"] == 210 and got[0]["end"] == 239
    assert "first_phrase" not in got[0]


@pytest.mark.parametrize("bad", [
    {"first_phrase": 5}, {"first_phrase": "x"}, {"last_phrase": 400}, {"title": " "},
    {"key_points": []}, {"first_phrase": 25, "last_phrase": 22}, {"first_phrase": True}])
def test_bad_topics_are_dropped(bad):
    assert [t["title"] for t in topics.clean([topic(**bad), "junk", topic(title="ok")], PHRASES)] == ["ok"]
    with pytest.raises(llm.InvalidModelOutput):
        topics.clean([topic(**bad)], PHRASES)


def test_facts_without_evidence_are_dropped():
    got = topics.clean([topic(example_phrase=None, key_points=[
        {"text": "real", "phrase": 22}, {"text": "invented", "phrase": None}, {"text": "x", "phrase": 999},
        "bare"])], PHRASES)[0]
    assert got["example"] == "" and got["key_points"] == ["real"]


def test_empty_chunk_is_allowed():
    assert topics.clean([], PHRASES) == []


def test_missing_topic_list_is_an_error():
    with pytest.raises(llm.InvalidModelOutput):
        topics.clean(None, PHRASES)


def flat(n):
    return [{"id": f"t{i}", "title": f"T{i}", "explanation": "", "example": "", "common_mistake": "",
             "key_points": ["k"], "start": i * 10, "end": i * 10 + 5} for i in range(n)]


def test_build_map_keeps_every_topic_exactly_once():
    plan = {"title": "L", "sections": [{"title": "A", "topics": ["t2", ["t0"], "t0", "nope"]}]}
    got = topics.build_map(flat(4), plan, None, None)
    assert [[t["id"] for t in s["topics"]] for s in got["sections"]] == [["t0", "t2"], ["t1", "t3"]]
    assert got["sections"][0]["topics"][1]["segments"] == [[20, 25]]


def test_slide_status_needs_proof():
    checks = [{"id": "t0", "page": 2, "quote": "a table stores rows and columns"},
              {"id": "t1", "page": 2, "quote": "invented quote that is not there"},
              {"id": "t2", "page": 0, "quote": ""}, {"id": "t3", "page": 1, "quote": "CSV"}]
    plan = {"sections": [{"title": "A", "topics": ["t0", "t1", "t2", "t3", "t4"]}]}
    got = topics.build_map(flat(5), plan, checks, ["CSV", "A table stores\nrows and columns."])
    assert [t["slides"] for t in got["sections"][0]["topics"]] == [
        {"status": "found", "page": 2, "quote": "a table stores rows and columns"}, {"status": "unknown"}, {"status": "not_found"},
        {"status": "mentioned", "page": 1, "quote": "CSV"}, {"status": "unknown"}]


def test_short_quote_must_be_a_whole_word():
    got = topics.build_map(flat(1), {}, [{"id": "t0", "page": 1, "quote": "C"}], ["CSV"])
    assert got["sections"][0]["topics"][0]["slides"] == {"status": "unknown"}


def test_no_slides_means_unknown():
    got = topics.build_map(flat(1), {"sections": "broken"}, None, None)
    assert got["sections"][0]["topics"][0]["slides"] == {"status": "unknown"}


ANSWER = "Строки становятся словарями, ключи берём из заголовка."


@pytest.mark.parametrize("quotes,manipulation,expected", [
    (["строки становятся словарями", "ключи берём из заголовка"], False, "green"),
    (["строки становятся словарями", ""], False, "yellow"),
    (["", ""], False, "red"),
    (["этого студент не писал", "и этого тоже"], False, "red"),
    (["строки становятся словарями", "ключи берём из заголовка"], True, "red")])
def test_verdict_needs_words_the_student_wrote(quotes, manipulation, expected):
    reply = {"quotes": quotes, "manipulation": manipulation, "feedback": "f"}
    assert grading.verdict(["a", "b"], ANSWER, reply)["status"] == expected


@pytest.mark.parametrize("bad", [
    {"quotes": ["x"], "manipulation": False}, {"quotes": [True, None], "manipulation": False},
    {"quotes": ["", ""]}, {}])
def test_verdict_rejects_wrong_shape(bad):
    with pytest.raises(llm.InvalidModelOutput):
        grading.verdict(["a", "b"], ANSWER, bad)


def test_unreadable_or_textless_slides_are_ignored(monkeypatch):
    writer, buf = PdfWriter(), io.BytesIO()
    writer.add_blank_page(72, 72)
    writer.write(buf)
    assert slides.pages(buf.getvalue()) is None  # a scan: no text must not mean "not on slides"
    assert slides.pages(b"not a pdf") is None


class FakeBedrock:
    def __init__(self, *replies):
        self.replies, self.models = list(replies), []

    def converse(self, **kw):
        self.models.append(kw["modelId"])
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return {"output": {"message": {"content": [{"reasoningContent": {}}, {"text": reply}]}}}


def busy():
    return ClientError({"Error": {"Code": "ThrottlingException", "Message": "m"}}, "Converse")


def test_llm_reads_json_inside_noise():
    fake = FakeBedrock('<think>{"no":1}</think>```json\n{"a": 1}\n```')
    assert llm.ask_json("s", "u", client=fake) == {"a": 1}


def test_llm_falls_back_to_second_model():
    fake = FakeBedrock(busy(), '{"ok": true}')
    assert llm.ask_json("s", "u", client=fake) == {"ok": True}
    assert fake.models == ["model-a", "model-b"]


def test_llm_errors():
    with pytest.raises(llm.ModelUnavailable):
        llm.ask_json("s", "u", client=FakeBedrock(busy(), busy()))
    with pytest.raises(llm.InvalidModelOutput):
        llm.ask_json("s", "u", client=FakeBedrock("nope", "[1]"))


def test_extra_closing_brace_is_forgiven():
    assert llm.parse('{"topics": [{"a": 1}]}}') == {"topics": [{"a": 1}]}


def test_list_of_terms_is_not_an_explanation():
    got = topics.build_map(flat(1), {}, [{"id": "t0", "page": 1, "quote": "AVG\nCOUNT\nMAX\nMIN"}], ["AVG\nCOUNT\nMAX\nMIN"])
    assert got["sections"][0]["topics"][0]["slides"] == {"status": "mentioned", "page": 1, "quote": "AVG COUNT MAX MIN"}


def test_repeats_keep_the_first_topic_and_all_places():
    got = topics.fold_repeats(flat(4), [{"id": "t2", "of": "t0"}, {"id": "t3", "of": "t2"},
                                        {"id": "t0", "of": "t1"}, {"id": "t9", "of": "t0"}])
    assert [t["id"] for t in got] == ["t0", "t1"]
    assert len(got[0]["segments"]) == 3 and len(got[1]["segments"]) == 1
    assert len(topics.fold_repeats(flat(2), None)) == 2
