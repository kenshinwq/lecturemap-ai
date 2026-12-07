"""Pipeline step: long audio -> parts small enough for speech recognition.

Runs in the VPC without internet: a media decoder handles files uploaded by strangers.
"""
import csv
import logging
import os
import subprocess
import tempfile
from pathlib import Path

import aws

log = logging.getLogger()
FFMPEG = str(Path(__file__).resolve().parent / "ffmpeg")
MAX_SECONDS = 4 * 3600
MIN_PART = 1.0  # rounding can leave a tail of a few milliseconds, which recognition rejects


class BadAudio(Exception):
    pass


def cut(source, folder, seconds):
    """Returns [(file, start)]; ffmpeg reports the real start of every part."""
    listing = folder / "parts.csv"
    result = subprocess.run(
        [FFMPEG, "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", str(source),
         "-map", "0:a:0", "-vn", "-map_metadata", "-1", "-t", str(MAX_SECONDS), "-ac", "1", "-ar", "16000",
         "-sample_fmt", "s16", "-c:a", "flac", "-f", "segment", "-segment_time", str(seconds), "-reset_timestamps", "1",
         "-segment_list", str(listing), "-segment_list_type", "csv", str(folder / "part-%03d.flac")],
        capture_output=True, text=True, errors="replace", timeout=840, check=False)
    if result.returncode or not listing.exists():
        log.error("ffmpeg: %s", result.stderr[-1500:])
        raise BadAudio("the file could not be read as audio")
    with listing.open(newline="") as f:
        rows = [(folder / row[0], float(row[1])) for row in csv.reader(f)
                if row and float(row[2]) - float(row[1]) >= MIN_PART]
    if not rows:
        raise BadAudio("the file holds no audio")
    return rows


def handler(event, context):
    lid, key = event["lecture_id"], event["key"]
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        source = folder / ("source" + Path(key).suffix)
        aws.s3().download_file(aws.bucket(), key, str(source))
        parts = cut(source, folder, int(os.environ.get("PART_SECONDS", "600")))
        for index, (file, _) in enumerate(parts):
            aws.s3().upload_file(str(file), aws.bucket(), f"work/{lid}/part-{index}.flac")
    return {"parts": [{"lecture_id": lid, "language": event["language"], "index": i, "start": start}
                      for i, (_, start) in enumerate(parts)]}
