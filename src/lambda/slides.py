"""Text of each PDF page."""
import io
import logging

from pypdf import PdfReader

log = logging.getLogger()
MAX_CHARS = 40000


def pages(data):
    """Page texts, or None when slides cannot be compared: broken, scanned or too long.

    None makes every topic "unknown": a missing text must never look like "not on the slides".
    """
    try:
        texts = [p.extract_text() or "" for p in PdfReader(io.BytesIO(data)).pages]
    except Exception:
        log.warning("slides could not be read", exc_info=True)
        return None
    total = sum(len(t.strip()) for t in texts)
    if not 0 < total <= MAX_CHARS:
        log.warning("slides skipped: %s characters", total)
        return None
    return texts
