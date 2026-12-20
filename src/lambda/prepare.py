"""Pipeline step: recognised speech -> numbered phrases -> text chunks; also reads the slides."""
import os

import aws
import slides
import transcript

MAX_CHUNKS = 10


def handler(event, context):
    lid = event["lecture_id"]
    segments = [s for i in range(event["part_count"]) for s in aws.read_json(f"work/{lid}/speech-{i}.json")]
    phrases = transcript.to_phrases(segments)
    # Long lectures get bigger chunks: the map must stay readable.
    size = max(int(os.environ.get("CHUNK_CHARS", "6000")), sum(len(p["text"]) for p in phrases) // MAX_CHUNKS)
    chunks = transcript.to_chunks(phrases, size)
    for index, chunk in enumerate(chunks):
        aws.write_json(f"work/{lid}/chunk-{index}.json", chunk)
    aws.write_json(f"transcript/{lid}.json", phrases)  # kept with the lecture, for questions
    item = aws.table().get_item(Key={"lecture_id": lid})["Item"]
    pages = slides.pages(aws.read_bytes(f"slides/{lid}/slides.pdf")) if item["has_slides"] else None
    aws.write_json(f"work/{lid}/meta.json", {"duration": int(phrases[-1]["end"]), "pages": pages})
    return {"chunks": [{"lecture_id": lid, "output_language": event["output_language"], "index": i}
                       for i in range(len(chunks))]}
