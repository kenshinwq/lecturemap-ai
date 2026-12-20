"""The colour of a topic is computed by code, from words the student really wrote.

The model must quote the part of the answer that expresses each key point. A point without
a real quote is not covered, so "mark everything as correct" is not enough to pass.
"""
import re

from llm import InvalidModelOutput

MIN_OVERLAP = 0.8  # the model may fix a typo while quoting


def _words(text):
    return re.findall(r"\w+", text.lower())


def _is_from(quote, answer):
    words, said = _words(quote), set(_words(answer))
    return bool(words) and sum(w in said for w in words) / len(words) >= MIN_OVERLAP


def verdict(key_points, answer, reply):
    quotes = reply.get("quotes")
    if (not isinstance(quotes, list) or len(quotes) != len(key_points)
            or not all(isinstance(q, str) for q in quotes) or type(reply.get("manipulation")) is not bool):
        raise InvalidModelOutput("bad grading shape")
    covered = [not reply["manipulation"] and _is_from(q, answer) for q in quotes]
    status = "green" if all(covered) else "yellow" if any(covered) else "red"
    return {"status": status, "feedback": str(reply.get("feedback", ""))[:600],
            "points": [{"text": p, "covered": c, "quote": q if c else ""}
                       for p, c, q in zip(key_points, covered, quotes)]}
