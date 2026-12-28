from importlib import metadata
import json
import re
import sys

def inventory() -> list[dict[str, str]]:
    records: list[dict[str, str]] = []
    seen: set[str] = set()
    for dist in metadata.distributions():
        name = dist.metadata["Name"]
        if not name:
            raise ValueError("unnamed distribution")
        normalized = re.sub(r"[-_.]+", "-", name).lower()
        if normalized in seen:
            raise ValueError(f"duplicate visible distribution: {normalized}")
        seen.add(normalized)
        records.append({"name": normalized, "version": dist.version})
    return sorted(records, key=lambda row: row["name"])

if __name__ == "__main__":
    print(json.dumps({"python": sys.version.split()[0], "packages": inventory()},
                     indent=2, sort_keys=True))
