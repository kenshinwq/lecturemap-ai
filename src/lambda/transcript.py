"""Turns recognised speech into numbered phrases whose time is known exactly."""
# Whisper invents text in silence; these are the thresholds its authors use to detect that.
MAX_NO_SPEECH, MIN_LOGPROB = 0.6, -1.0


class EmptyTranscript(Exception):
    pass


def _is_speech(segment):
    silent = segment.get("no_speech_prob", 0) > MAX_NO_SPEECH and segment.get("avg_logprob", 0) < MIN_LOGPROB
    return bool(segment["text"].strip()) and not silent


def to_phrases(segments):
    spoken = [s for s in segments if _is_speech(s)]
    if not spoken:
        raise EmptyTranscript("no speech found")
    return [{"n": n, "start": s["start"], "end": s["end"], "text": s["text"].strip()}
            for n, s in enumerate(spoken)]


def to_chunks(phrases, max_chars):
    chunks, size = [[]], 0
    for phrase in phrases:
        length = len(phrase["text"])
        if chunks[-1] and size + length > max_chars:
            chunks.append([])
            size = 0
        chunks[-1].append(phrase)
        size += length
    return chunks
