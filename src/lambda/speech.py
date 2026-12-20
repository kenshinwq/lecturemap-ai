"""Pipeline Map step: one audio part -> recognised segments with lecture time (Whisper on Groq)."""
import json
import logging
import os
import urllib.error
import urllib.request
import uuid
from functools import lru_cache

import boto3

import aws
import transcript

log = logging.getLogger()
URL = "https://api.groq.com/openai/v1/audio/transcriptions"
KEPT = ("text", "no_speech_prob", "avg_logprob")


class SpeechUnavailable(Exception):
    """Busy or rate limited. Step Functions retries this."""


class SpeechRejected(Exception):
    """A wrong key or request: retrying cannot help."""


@lru_cache(maxsize=1)
def api_key():
    reply = boto3.client("ssm").get_parameter(Name=os.environ["SPEECH_KEY_PARAMETER"], WithDecryption=True)
    return reply["Parameter"]["Value"].strip()


def form(fields, audio, name, mime):
    boundary = uuid.uuid4().hex
    text = "".join(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'
                   for k, v in fields.items())
    head = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\n'
            f"Content-Type: {mime}\r\n\r\n")
    return (text + head).encode() + audio + f"\r\n--{boundary}--\r\n".encode(), boundary


def recognise(audio, language, name="part.flac", mime="audio/flac", timeout=200):
    body, boundary = form({"model": os.environ.get("SPEECH_MODEL", "whisper-large-v3"),
                           **({"language": language} if language else {}),  # None: Whisper finds it itself
                           "response_format": "verbose_json", "temperature": "0",
                           "timestamp_granularities[]": "segment"}, audio, name, mime)
    request = urllib.request.Request(URL, data=body, headers={
        "Authorization": f"Bearer {api_key()}", "User-Agent": "lecturemap/1.0",
        "Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as reply:
            segments = json.load(reply).get("segments")
    except urllib.error.HTTPError as e:
        log.warning("speech API: HTTP %s %s", e.code, e.read()[:500])
        kind = SpeechUnavailable if e.code in (408, 429) or e.code >= 500 else SpeechRejected
        raise kind(f"HTTP {e.code}") from None
    except (OSError, ValueError) as e:
        raise SpeechUnavailable(type(e).__name__) from None
    if not isinstance(segments, list):
        raise SpeechUnavailable("no segments in the reply")
    return segments


def spoken(segments):
    """Without the text that Whisper invents in silence. An empty list if nothing was said."""
    try:
        return transcript.to_phrases(segments)
    except transcript.EmptyTranscript:
        return []


def handler(event, context):
    lid, index, offset = event["lecture_id"], event["index"], event["start"]
    segments = recognise(aws.read_bytes(f"work/{lid}/part-{index}.flac"), event["language"])
    aws.write_json(f"work/{lid}/speech-{index}.json", [
        {"start": s["start"] + offset, "end": s["end"] + offset, **{k: s[k] for k in KEPT if k in s}}
        for s in segments])
    return {"segments": len(segments)}
