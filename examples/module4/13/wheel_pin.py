from hashlib import file_digest
from pathlib import Path

dist = Path(__file__).resolve().parents[1] / "batchmeter" / "dist"
wheel = dist / "batchmeter-0.1.0-py3-none-any.whl"
with wheel.open("rb") as stream:
    digest = file_digest(stream, "sha256").hexdigest()
print(f"batchmeter==0.1.0 --hash=sha256:{digest}")
