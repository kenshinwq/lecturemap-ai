import hashlib
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src" / "lambda"))
os.environ.update({
    "AWS_DEFAULT_REGION": "eu-north-1", "AWS_REGION": "eu-north-1",
    "AWS_ACCESS_KEY_ID": "test", "AWS_SECRET_ACCESS_KEY": "test",
    "TABLE_NAME": "lectures", "MEDIA_BUCKET": "media", "MODEL_IDS": "model-a,model-b",
    "ACCESS_CODE_HASH": hashlib.sha256(b"secret-code").hexdigest(),
})
os.environ.pop("AWS_PROFILE", None)
