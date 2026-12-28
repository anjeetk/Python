from importlib.util import find_spec
from pathlib import Path
import json
import sys
import sysconfig

def report(package: str) -> dict[str, object]:
    spec = find_spec(package)
    root = Path(sys.prefix)
    return {
        "version": sys.version.split()[0],
        "executable": sys.executable,
        "prefix": str(root),
        "base": sys.base_prefix,
        "virtual": sys.prefix != sys.base_prefix,
        "config": (root / "pyvenv.cfg").is_file(),
        "purelib": sysconfig.get_path("purelib"),
        "origin": None if spec is None else spec.origin,
        "search": sys.path,
    }

if __name__ == "__main__":
    print(json.dumps(report("batchmeter"), indent=2))
