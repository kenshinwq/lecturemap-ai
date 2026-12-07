import io
import json
import shutil
import subprocess
import urllib.error
from pathlib import Path
from types import SimpleNamespace

import pytest

import aws
import speech
import split

CTX = SimpleNamespace(aws_request_id="r")
EVENT = {"lecture_id": "L", "language": "ru", "index": 2, "start": 1200.0}


@pytest.fixture
def groq(monkeypatch):
    saved, seen = {}, []

    def setup(reply):
        monkeypatch.setattr(speech, "api_key", lambda: "secret")
        monkeypatch.setattr(aws, "read_bytes", lambda key: b"AUDIO")
        monkeypatch.setattr(aws, "write_json", lambda key, value: saved.update({key: value}))

        def fake(request, timeout):
            seen.append(request)
            if isinstance(reply, Exception):
                raise reply
            return io.BytesIO(json.dumps(reply).encode())
        monkeypatch.setattr(speech.urllib.request, "urlopen", fake)
        return saved, seen
    return setup


def http_error(code):
    return urllib.error.HTTPError("u", code, "m", {}, io.BytesIO(b"secret details"))


def test_part_offset_is_added(groq):
    saved, seen = groq({"segments": [{"start": 1.0, "end": 3.0, "text": " hi", "no_speech_prob": 0.1,
                                      "avg_logprob": -0.2, "tokens": [1]}]})
    assert speech.handler(EVENT, CTX) == {"segments": 1}
    assert saved["work/L/speech-2.json"] == [
        {"start": 1201.0, "end": 1203.0, "text": " hi", "no_speech_prob": 0.1, "avg_logprob": -0.2}]
    body = seen[0].data
    assert b"AUDIO" in body and b'name="language"\r\n\r\nru\r\n' in body and b"verbose_json" in body
    assert seen[0].get_header("Authorization") == "Bearer secret"


@pytest.mark.parametrize("error", [http_error(429), http_error(503), urllib.error.URLError("x"), TimeoutError()])
def test_temporary_errors_are_retryable(groq, error):
    groq(error)
    with pytest.raises(speech.SpeechUnavailable):
        speech.handler(EVENT, CTX)


def test_permanent_error_and_bad_reply(groq):
    groq(http_error(401))
    with pytest.raises(speech.SpeechRejected):
        speech.handler(EVENT, CTX)
    groq({"text": "no segments"})
    with pytest.raises(speech.SpeechUnavailable):
        speech.handler(EVENT, CTX)


needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg is not installed")


@needs_ffmpeg
def test_split_cuts_real_audio(monkeypatch, tmp_path):
    source = tmp_path / "tone.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=duration=25", str(source)], check=True)
    uploaded = {}
    fake = SimpleNamespace(
        download_file=lambda b, k, path: shutil.copy(source, path),
        upload_file=lambda path, b, k: uploaded.update({k: Path(path).read_bytes()}))
    monkeypatch.setattr(aws, "s3", lambda: fake)
    monkeypatch.setattr(split, "FFMPEG", "ffmpeg")
    monkeypatch.setenv("PART_SECONDS", "10")
    got = split.handler({"lecture_id": "L", "key": "audio/L/lecture.mp3", "language": "ru"}, CTX)["parts"]
    assert [p["index"] for p in got] == [0, 1, 2]
    assert [round(p["start"]) for p in got] == [0, 10, 20]
    assert uploaded["work/L/part-0.flac"][:4] == b"fLaC" and len(uploaded) == 3


@needs_ffmpeg
def test_tiny_tail_is_dropped(monkeypatch, tmp_path):
    source = tmp_path / "tone.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=duration=20.05", str(source)], check=True)
    monkeypatch.setattr(split, "FFMPEG", "ffmpeg")
    assert len(split.cut(source, tmp_path, 10)) == 2


@needs_ffmpeg
def test_split_rejects_non_audio(monkeypatch):
    def download(b, k, path):
        with open(path, "w") as f:
            f.write("not audio")
    monkeypatch.setattr(aws, "s3", lambda: SimpleNamespace(download_file=download))
    monkeypatch.setattr(split, "FFMPEG", "ffmpeg")
    with pytest.raises(split.BadAudio):
        split.handler({"lecture_id": "L", "key": "audio/L/lecture.mp3", "language": "ru"}, CTX)
