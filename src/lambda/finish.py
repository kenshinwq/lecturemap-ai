"""Last pipeline step: puts the lessons into the map and saves the lecture."""
import aws


def handler(event, context):
    lid = event["lecture_id"]
    result = aws.read_json(f"work/{lid}/map.json")
    # A lesson that failed has no id. Its topic keeps the short explanation.
    written = {r["id"]: aws.read_json(f"work/{lid}/lesson-{r['id']}.json") for r in event["lessons"] if r["id"]}
    sections = [{**s, "topics": [{**t, **written.get(t["id"], {})} for t in s["topics"]]} for s in result["sections"]]
    count = sum(len(s["topics"]) for s in sections)
    aws.table().update_item(
        Key={"lecture_id": lid}, UpdateExpression="SET #s = :s, #r = :r, topic_count = :n",
        ExpressionAttributeNames={"#s": "status", "#r": "result"},
        ExpressionAttributeValues={":s": "COMPLETED", ":r": aws.pack({**result, "sections": sections}), ":n": count})
    return {"lessons": len(written)}
