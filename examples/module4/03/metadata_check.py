from email.parser import BytesParser
from pathlib import Path
import tomllib
from zipfile import ZipFile

def verify(root: Path) -> None:
    with (root / "pyproject.toml").open("rb") as stream:
        project = tomllib.load(stream)["project"]
    wheels = list((root / "dist").glob("*.whl"))
    if len(wheels) != 1:
        raise RuntimeError("build exactly one wheel in a clean dist directory")
    with ZipFile(wheels[0]) as archive:
        names = [n for n in archive.namelist() if n.endswith(".dist-info/METADATA")]
        if len(names) != 1:
            raise ValueError("expected one metadata record")
        meta = BytesParser().parsebytes(archive.read(names[0]))
        for field, key in (("Name", "name"), ("Version", "version"),
                           ("Requires-Python", "requires-python")):
            if meta[field] != project[key]:
                raise ValueError(f"metadata mismatch: {field}")
        print(meta["Name"], meta["Version"], meta["Requires-Python"])

if __name__ == "__main__":
    verify(Path(__file__).resolve().parents[1] / "batchmeter")
