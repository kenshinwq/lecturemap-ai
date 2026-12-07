"""Builds the Lambda packages on any OS: build/lambda (all code) and build/media (split + ffmpeg)."""
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "src" / "lambda", ROOT / "build"
LINUX = ["--no-deps", "--platform", "manylinux2014_x86_64", "--python-version", "3.12", "--only-binary=:all:"]
FFMPEG = "imageio-ffmpeg==0.7.0"  # carries a static Linux ffmpeg


def pip(*args):
    subprocess.run([sys.executable, "-m", "pip", "--disable-pip-version-check", *args], check=True)


def fresh(name):
    folder = OUT / name
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    return folder


code = fresh("lambda")
pip("install", "-q", "--no-compile", *LINUX, "-r", str(SRC / "requirements.txt"), "-t", str(code))
for file in SRC.glob("*.py"):
    shutil.copy(file, code)

media = fresh("media")
for name in ("aws.py", "split.py"):
    shutil.copy(SRC / name, media)
with tempfile.TemporaryDirectory() as tmp:
    pip("download", "-q", *LINUX, FFMPEG, "-d", tmp)
    with zipfile.ZipFile(next(Path(tmp).glob("*.whl"))) as wheel:
        binary = next(n for n in wheel.namelist() if "/binaries/ffmpeg-linux" in n)
        with wheel.open(binary) as src, (media / "ffmpeg").open("wb") as dst:
            shutil.copyfileobj(src, dst)
print(f"built {OUT}")
