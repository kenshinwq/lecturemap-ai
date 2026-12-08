"""Checks model output and builds the lecture map. Times and statuses are decided here, not by AI."""
import re

from llm import InvalidModelOutput

TEXT_FIELDS = ("title", "explanation", "example", "common_mistake")
MAX_POINTS = 4
MIN_EXPLAINING_WORDS = 4  # a shorter quote is just a term on the slide


def _text(value):
    return value.strip() if isinstance(value, str) else ""


def _dicts(value):
    return [v for v in value if isinstance(v, dict)] if isinstance(value, list) else []


def _said(number, by_number):
    return type(number) is int and number in by_number


def _clean_one(topic, by_number):
    first, last = topic.get("first_phrase"), topic.get("last_phrase")
    if type(first) is not int or type(last) is not int or first > last:
        return None
    # A fact counts only with the number of a phrase where the lecturer says it.
    points = [_text(p.get("text")) for p in _dicts(topic.get("key_points"))
              if _text(p.get("text")) and _said(p.get("phrase"), by_number)]
    fields = {f: _text(topic.get(f)) for f in TEXT_FIELDS}
    if not _said(topic.get("example_phrase"), by_number):
        fields = {**fields, "example": ""}
    if first not in by_number or last not in by_number or not fields["title"] or not points:
        return None
    return {**fields, "key_points": points[:MAX_POINTS],
            "start": int(by_number[first]["start"]), "end": int(by_number[last]["end"])}


def clean(raw, phrases):
    if not isinstance(raw, list):
        raise InvalidModelOutput("no topic list")
    by_number = {p["n"]: p for p in phrases}
    good = [t for t in (_clean_one(c, by_number) for c in _dicts(raw)) if t]
    if raw and not good:
        raise InvalidModelOutput("no valid topics")
    return good


def _norm(text):
    return re.sub(r"\W+", " ", text.lower()).strip()


def _slide_status(check, pages):
    if not pages or not check or type(check.get("page")) is not int:
        return {"status": "unknown"}
    page, quote = check["page"], _text(check.get("quote"))
    if page == 0:
        return {"status": "not_found"}
    words = _norm(quote)
    # A list of terms, one per line, explains nothing however long it is.
    longest = max((len(_norm(line).split()) for line in quote.splitlines()), default=0)
    # The slide counts only when the quoted words really are on that page.
    if not 1 <= page <= len(pages) or not words or f" {words} " not in f" {_norm(pages[page - 1])} ":
        return {"status": "unknown"}
    if longest >= MIN_EXPLAINING_WORDS:
        return {"status": "found", "page": page, "quote": " ".join(quote.split())}
    return {"status": "mentioned", "page": page, "quote": " ".join(quote.split())}


def _section_ids(section):
    listed = section.get("topics") if isinstance(section.get("topics"), list) else []
    return [str(i) for item in listed for i in (item if isinstance(item, list) else [item])]


def fold_repeats(flat, repeats):
    """Topics the lecturer returns to: the first one stays and gets the other places in the recording."""
    order = {t["id"]: i for i, t in enumerate(flat)}
    target = {}
    for r in _dicts(repeats):
        later, first = str(r.get("id")), str(r.get("of"))
        first = target.get(first, first)
        if later in order and first in order and order[first] < order[later] and later not in target:
            target = {**target, later: first}
    # A topic that others were folded into must stay itself.
    target = {k: target.get(v, v) for k, v in target.items()}
    return [{**t, "segments": [[o["start"], o["end"]] for o in flat if target.get(o["id"], o["id"]) == t["id"]]}
            for t in flat if t["id"] not in target]


def build_map(flat, plan, checks, pages):
    by_id = {str(c.get("id")): c for c in _dicts(checks)}
    full = [{**t, "segments": t.get("segments") or [[t["start"], t["end"]]], "slides": _slide_status(by_id.get(t["id"]), pages)}
            for t in flat]
    used, sections = set(), []
    for section in _dicts(plan.get("sections")):
        wanted = set(_section_ids(section)) - used
        members = [t for t in full if t["id"] in wanted]
        if members:
            used = used | {t["id"] for t in members}
            sections = [*sections, {"title": _text(section.get("title")) or "…", "topics": members}]
    rest = [t for t in full if t["id"] not in used]
    if rest:
        sections = [*sections, {"title": "…", "topics": rest}]
    return {"title": _text(plan.get("title")), "sections": sections}
