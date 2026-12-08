"""AWS clients and small S3 helpers. Clients are created once per Lambda container."""
import gzip
import json
import os
from functools import lru_cache

import boto3
from botocore.config import Config


@lru_cache(maxsize=1)
def table():
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


@lru_cache(maxsize=1)
def users():
    return boto3.resource("dynamodb").Table(os.environ["USERS_TABLE"])


@lru_cache(maxsize=1)
def s3():
    # The regional endpoint keeps presigned links valid for buckets outside us-east-1.
    region = os.environ["AWS_REGION"]
    return boto3.client("s3", region_name=region, endpoint_url=f"https://s3.{region}.amazonaws.com",
                        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}))


def pack(value):
    """A DynamoDB item holds 400 KB, so the lecture map is stored compressed."""
    return gzip.compress(json.dumps(value, ensure_ascii=False).encode())


def unpack(stored):
    if isinstance(stored, str):  # lectures saved before compression
        return json.loads(stored)
    return json.loads(gzip.decompress(getattr(stored, "value", stored)))


def bucket():
    return os.environ["MEDIA_BUCKET"]


def read_bytes(key):
    return s3().get_object(Bucket=bucket(), Key=key)["Body"].read()


def read_json(key):
    return json.loads(read_bytes(key))


def write_json(key, value):
    s3().put_object(Bucket=bucket(), Key=key, Body=json.dumps(value, ensure_ascii=False).encode(),
                    ContentType="application/json")
