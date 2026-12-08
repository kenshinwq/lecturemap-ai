"""Checks a lesson and its quiz. Text without a real phrase behind it is not shown to the student."""
import random

from llm import InvalidModelOutput

MARGIN = 20  # seconds around the topic, so that a thought is not cut
MAX_PARTS, MAX_QUESTIONS, OPTIONS = 6, 3, 4
MAX_CHARS = 24000


def source(topic, phrases):
    near = [p for p in phrases if any(p["end"] >= a - MARGIN and p["start"] <= b + MARGIN for a, b in topic["segments"])]
    total, kept = 0, []
    for p in near:
        total += len(p["text"])
        if total > MAX_CHARS:
            break
        kept = [*kept, p]
    return kept


def _text(value):
    return value.strip() if isinstance(value, str) else ""


def _items(value, numbers):
    """Only the items that name a phrase the lecturer really said."""
    return [v for v in (value if isinstance(value, list) else [])
            if isinstance(v, dict) and type(v.get("phrase")) is int and v["phrase"] in numbers]


def _question(raw):
    question, options, answer = _text(raw.get("question")), raw.get("options"), raw.get("answer")
    if not question or not isinstance(options, list) or len(options) != OPTIONS or type(answer) is not int:
        return None
    texts = [_text(o) for o in options]
    if not all(texts) or len({t.lower() for t in texts}) != OPTIONS or not 0 <= answer < OPTIONS:
        return None
    # Models like to put the right answer first. The seed keeps the order stable for a question.
    order = random.Random(question).sample(range(OPTIONS), OPTIONS)
    return {"question": question, "options": [texts[i] for i in order], "answer": order.index(answer),
            "why": _text(raw.get("why"))}


def clean(reply, numbers):
    parts = [{"heading": _text(p.get("heading")), "text": _text(p.get("text"))}
             for p in _items(reply.get("parts"), numbers) if _text(p.get("text"))]
    if not parts:
        raise InvalidModelOutput("the lesson is empty")
    quiz = [q for q in (_question(r) for r in _items(reply.get("quiz"), numbers)) if q]
    return {"parts": parts[:MAX_PARTS], "quiz": quiz}


def agreed(quiz, checks):
    """Keeps a question only if a second reader, who did not see the key, found the same single answer."""
    found = {c.get("id"): c for c in (checks if isinstance(checks, list) else []) if isinstance(c, dict)}
    return [q for i, q in enumerate(quiz)
            if found.get(i, {}).get("correct") == [q["answer"]] and found[i].get("sound") is True][:MAX_QUESTIONS]
