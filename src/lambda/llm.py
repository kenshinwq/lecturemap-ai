"""Amazon Bedrock access: JSON answers, with fallback to the next model in MODEL_IDS."""
import json
import logging
import os
import re
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

log = logging.getLogger()
log.setLevel(logging.INFO)
LANGUAGES = {"ru": "Russian", "kk": "Kazakh", "en": "English"}


class ModelUnavailable(Exception):
    """Every configured model failed. Step Functions retries this."""


class InvalidModelOutput(Exception):
    """The model answered, but not in the required shape. Step Functions retries this."""


@lru_cache(maxsize=1)
def bedrock():
    return boto3.client("bedrock-runtime", config=Config(
        read_timeout=int(os.environ.get("MODEL_TIMEOUT", "120")), connect_timeout=5,
        retries={"total_max_attempts": 1}))


def parse(text):
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL)
    try:
        # Reads the first object only: Qwen sometimes adds an extra closing brace.
        return json.JSONDecoder().raw_decode(text, text.index("{"))[0]
    except ValueError:
        raise InvalidModelOutput("the reply holds no JSON object") from None


def ask_json(system, user, max_tokens=8000, client=None):
    client = client or bedrock()
    error = ModelUnavailable("no models configured")
    for model in os.environ["MODEL_IDS"].split(","):
        try:
            reply = client.converse(
                modelId=model, system=[{"text": system + " Reply with one JSON object only."}],
                messages=[{"role": "user", "content": [{"text": user + "\n/no_think"}]}],
                inferenceConfig={"maxTokens": max_tokens, "temperature": 0})
            log.info("model=%s stop=%s usage=%s", model, reply.get("stopReason"), reply.get("usage"))
            return parse("".join(c.get("text", "") for c in reply["output"]["message"]["content"]))
        except InvalidModelOutput as e:
            error = e
        except (ClientError, BotoCoreError) as e:
            error = ModelUnavailable(f"{model}: {e}")
        log.warning("model %s failed: %s", model, error)
    raise error
