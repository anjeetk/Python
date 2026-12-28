/* Python Field Guide · Module 4 · Production Python
   Documentation map: docs.python.org/3.13/library/{venv,logging,unittest.mock}.html
   docs.astral.sh/uv/concepts/projects/sync/ · packaging.python.org/en/latest/
   docs.pydantic.dev/latest/ · docs.pytest.org/en/stable/ · pytest-asyncio.readthedocs.io
   docs.astral.sh/ruff/ · mypy.readthedocs.io · github.com/microsoft/pyright
   pip.pypa.io/en/stable/topics/secure-installs/ · github.com/pypa/pip-audit */
(() => {
  "use strict";
  const lesson = (...sections) => ({sections});
  const code = (caption,lang,body) => ({caption,lang,code:body.trim()});
  const py = (caption,body) => code(caption,"python",body);
  const shell = (caption,body) => code(caption,"bash",body);
  const toml = (caption,body) => code(caption,"toml",body);
  const table = (...rows) => ({table:rows});
  const ask = (question,...answer) => ({question,answer});
  const note = text => ({note:text});
  const h = heading => ({heading});

  PythonGuide.register(4, [
    // 1. Virtual environments
    lesson([
      "A virtual environment gives an interpreter a project-specific installation prefix and import search path. It normally shares its base Python’s standard library. It does not own a separate kernel, network namespace or filesystem. Diagnose environment issues by asking which executable ran and which file supplied each import.",
      "Activation is a convenience for interactive shells. A process manager already knows which program to start. Point it at the environment executable or installed console script. An explicit command avoids dependence on an operator’s PATH, prompt or login shell.",
      note("The Phase 5 ZIP includes examples/module4/. Run the numbered scripts from that folder. Commands for the shared batchmeter package start in examples/module4/batchmeter/. Shell commands use POSIX paths. On Windows the interpreter is normally under .venv\\Scripts\\python.exe.")
    ],[
      "The venv module creates a pyvenv.cfg containing a home entry and a policy for system site packages. It installs a copy or link of the interpreter and an environment-specific site-packages directory. In a normal 3.13 startup the site module participates in prefix initialization. Starting 3.13 with -S can hide that distinction. Python 3.14 moved this prefix handling into path initialization.",
      table(["Observation","Meaning","What can fool you"],
        ["sys.executable","Interpreter used by the running process","Resolving a symlink can point at a shared base binary."],
        ["sys.prefix vs sys.base_prefix","Environment prefix and underlying interpreter prefix","A custom loader or startup flags can affect detection."],
        ["sys.path","Ordered import locations after startup processing","The current directory, PYTHONPATH, .pth files and editable installs can shadow the intended package."],
        ["sysconfig.get_path('purelib')","Target for pure-Python distributions","It does not establish the origin of an already imported module."],
        ["VIRTUAL_ENV","Shell activation hint","It may be unset when invoked by absolute path or stale in a nested shell."]),
      "Imports first consult sys.modules for a previously loaded name. Restart a fresh worker when testing a path fix. Editing sys.path after a bad import can leave long-lived modules pointing at the old implementation."
    ],[
      py("01/environment_report.py · inspect the process that actually runs",`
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
`),
      shell("Compare a base process with an isolated environment · no downloads",`
python3.13 01/environment_report.py
python3.13 -m venv --without-pip .probe
.probe/bin/python -I 01/environment_report.py
`),
      "Expect virtual and config to be true in the second report. A null origin is normal for the uninstalled package. The -I flag ignores Python environment variables and user-site additions and avoids prepending an unsafe script directory. The environment’s own site-packages can still be processed."
    ],[
      "Installed command scripts typically contain an absolute interpreter path. Moving a virtual environment can leave working imports but broken commands. Recreate it at the final location. In containers keep the interpreter, ABI, shared libraries and installation path compatible across stages.",
      "A local file named logging.py can mask a standard module. Compare find_spec and the loaded module’s __file__ in a fresh process, both inside and outside the repository. A dotted find_spec lookup may import the parent package, so inspect trusted names only."
    ],[
      ask("An engineer activated the right environment but the service imports an old release. Where do you start?",
        "Capture the service’s interpreter, prefix and imported file origin. Inspect its unit command, working directory and injected paths. Compare with a clean isolated invocation and restart the actual worker after fixing the command."),
      ask("Should a deployment reuse a cached virtual environment from another host?",
        "Prefer cached wheels and recreate the environment at its final path. A copied environment can depend on absolute shebangs, platform libraries and a different base interpreter. Verify the installed command outside the checkout.")
    ]),

    // 2. Resolution and installation
    lesson([
      "Dependency resolution selects a graph satisfying version ranges, markers and interpreter requirements. Installation materializes artifacts for one target. A lock captures decisions. A running environment can still diverge through manual installations, an incompatible platform or an editable source tree.",
      "Use a project workflow with one authoritative dependency declaration and a reviewed lock. When another system requires requirements files, export from that graph and explain which groups and target platform the export represents."
    ],[
      "A resolver can backtrack when transitive constraints conflict. A candidate also needs an installable distribution for the target Python and platform. When no compatible wheel exists an installer may build from source, using a separate build environment with its own dependencies.",
      table(["Operation","Contract"],
        ["python -m pip install","Install requested requirements using the selected interpreter. Existing unrelated packages can remain."],
        ["pip constraints","Limit candidate versions for packages that are otherwise requested. A constraint alone does not request installation."],
        ["uv lock","Resolve project metadata into uv.lock. Existing compatible selections are normally preferred."],
        ["uv sync --locked","Require current lock metadata and synchronize the selected environment. By default sync removes extraneous packages."],
        ["uv run --locked","Check lock freshness and prepare the environment before running. By default run can retain extra packages."],
        ["--frozen","Use the existing lock without checking whether project metadata changed. This can hide drift."]),
      "The example package has no runtime dependencies by design. Its small lock shows the project itself. External tools and the PEP 517 backend are separate concerns. Run release checks in a clean environment rather than relying on a developer’s installed tools."
    ],[
      shell("Shared project · verify, sync and execute with uv",`
uv lock --check
uv sync --locked --no-dev --no-editable
uv run --locked --no-editable batchmeter 12 8 5
uv tree --locked
`),
      "The CLI should print 25. Compare the executable under .venv/bin with the environment report from Lesson 1. uv normally installs the project editable during development. A non-editable install is a better approximation of the shipped wheel.",
      shell("Alternative wheel installation · after building in Lesson 4",`
python3.13 -m venv .wheel-check
.wheel-check/bin/python -m pip install --no-index --find-links=dist batchmeter==0.1.0
.wheel-check/bin/python -m pip check
.wheel-check/bin/batchmeter 12 8 5
`),
      code("batchmeter/Dockerfile · cache dependencies separately from application source","bash",`
FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.15 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_PYTHON_DOWNLOADS=never UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable
USER 10001:10001
ENTRYPOINT ["/app/.venv/bin/batchmeter"]
`),
      "Build from the package directory using a BuildKit-capable engine. The first install layer depends only on metadata and the lock. Changing source invalidates the second layer. Resolve base and tool image tags to reviewed digests for a reproducible release. This example uses readable version tags and assumes the project metadata needs no extra files."
    ],[
      "A pip freeze listing describes one environment. It can include local paths or accidental tools and omits why a dependency was selected. Store the project inputs and resolver output separately. Use hashes for a controlled pip install and test wheel availability on each supported target.",
      "A cache hit is not proof of identical dependencies. Pin tool versions and record the interpreter and platform. Avoid mixing manual pip installs into a uv-managed environment that will be exactly synchronized later. Keep isolated build dependencies in the review as well."
    ],[
      ask("A developer changes pyproject.toml and CI succeeds using --frozen. What is missing?",
        "Add uv lock --check or use --locked during synchronization. Reserve frozen operation for a deliberate workflow that already verified the full metadata. Reject stale locks instead of silently resolving during deployment."),
      ask("Why does the same lock install in seconds on one Linux image and take minutes on another?",
        "Compare Python ABI, libc, architecture and compatible wheel tags. A source build may have been selected. Inspect installer diagnostics, build dependencies and cache hits. Build approved wheels for the actual target or choose a compatible image.")
    ]),

    // 3. Project metadata
    lesson([
      "pyproject.toml lets build frontends, distribution tooling and development tools read contracts from one file. These contracts have different consumers. A formatter setting has no effect on which dependencies a wheel requests. A build backend is not automatically installed for users of the finished wheel.",
      "Treat the file as source and inspect the generated metadata as output. This catches discrepancies between what a developer intended and what an installer will actually read."
    ],[
      table(["Standard or table","Responsibility"],
        ["PEP 518 · build-system.requires","Bootstrap the packages needed to run the build backend."],
        ["PEP 517 · build-backend","Define the frontend/backend interface for metadata, wheel and source-distribution hooks."],
        ["PEP 621 · project","Declare standardized package metadata such as name, version, Python range and runtime requirements."],
        ["project.optional-dependencies","Publish named extras that consumers can request."],
        ["dependency-groups","Group local development requirements such as test tools without publishing them as wheel extras."],
        ["tool.*","Namespaced settings read by particular tools. A consumer has to load its own section."]),
      "When a field such as version is supplied dynamically, declare it in dynamic and configure the backend to produce it. Do not simultaneously declare a static value. Build isolation provisions build requirements separately and may execute backend code. It is not a security sandbox.",
      "Hatchling works well for conventional Python layouts with explicit file selection. Setuptools supports extensive legacy and extension workflows. Maturin builds Rust-backed distributions. The lab uses uv_build for a conventional pure-Python src layout and a matching local uv frontend."
    ],[
      toml("batchmeter/pyproject.toml · complete project and tool configuration","[build-system]\nrequires = [\"uv_build>=0.13.15,<0.14\"]\nbuild-backend = \"uv_build\"\n\n[project]\nname = \"batchmeter\"\nversion = \"0.1.0\"\ndescription = \"Validate and summarize bounded batches of integer counts\"\nrequires-python = \">=3.13\"\ndependencies = []\n\n[project.scripts]\nbatchmeter = \"batchmeter.cli:main\"\n\n[tool.ruff]\ntarget-version = \"py313\"\nline-length = 88\n\n[tool.ruff.lint]\nselect = [\"E4\", \"E7\", \"E9\", \"F\", \"I\", \"B\", \"UP\"]\n\n[tool.mypy]\npython_version = \"3.13\"\nstrict = true\nwarn_unused_configs = true\n\n[tool.pyright]\npythonVersion = \"3.13\"\ntypeCheckingMode = \"strict\"\ninclude = [\"src\"]\n\n[tool.pytest.ini_options]\naddopts = \"-ra --strict-markers --strict-config\"\ntestpaths = [\"tests\"]\nmarkers = [\"integration: checks the installed CLI\"]\nasyncio_mode = \"strict\""),
      py("03/metadata_check.py · compare the declaration with built wheel metadata",`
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
`),
      "Run uv build from batchmeter and then python3.13 ../03/metadata_check.py. This contract test deliberately expects the lab’s exact static strings. For general-purpose checks canonicalize distribution names, version specifiers and markers before comparing. The settings for pytest assume pytest-asyncio is installed in a separate test environment."
    ],[
      "A runtime package imported by a build hook may not exist in the isolated build environment. Avoid importing the application to discover its version when that pulls in runtime services. Use static metadata or a backend-supported version provider.",
      "TOML dotted keys create nested tables. A misspelled tool name may be silently ignored. Validate with each actual tool using the intended project root. The build backend requirement is bounded here to the matching uv series. Review the range when changing the pinned frontend."
    ],[
      ask("A dependency appears under build-system.requires but the installed application cannot import it. Why?",
        "The installer used that requirement to run the backend. Declare packages needed by runtime behavior in project.dependencies or a documented extra. Rebuild and inspect Requires-Dist in METADATA."),
      ask("How would you prove a source archive is sufficient for users without the repository?",
        "Build an sdist, build the wheel from that archive in clean isolation and run the installed command outside the checkout. Check version derivation, generated files, package data and header inclusion without relying on Git metadata.")
    ]),

    // 4. Packaging
    lesson([
      "The release unit is the artifact a consumer installs. A repository contains tests, tools and local configuration that may never enter that artifact. A src layout puts importable code below the checkout root so tests are less likely to import an accidental working copy.",
      "Keep the command-line interface thin. Parse arguments, invoke typed domain logic and map misuse to a predictable exit status. Preserve a separate importable API for other Python clients."
    ],[
      "A wheel is a ZIP-format distribution containing importable files and a .dist-info directory. METADATA describes the release. WHEEL includes compatibility tags. RECORD inventories installed files with selected hashes and sizes. An sdist contains the inputs needed to build a wheel and may require native compilers or a backend.",
      table(["Boundary","What to verify"],
        ["batchmeter-0.1.0-py3-none-any.whl","Pure Python wheel tag. Requires-Python independently restricts installation to 3.13 or newer."],
        ["project.scripts","An installer generates a console launcher that calls batchmeter.cli:main and uses its return value as the exit status."],
        ["src/batchmeter/py.typed","A marker tells type checkers this installed package supplies inline typing information."],
        ["Editable install","Useful for rapid edits. It can mask omitted files and stale packaging declarations."],
        ["Private index","Configure approved origins and credentials outside source files. Review how name collisions are handled."]),
      "Semantic versioning communicates compatibility expectations. Define the public surface including exit statuses, output, configuration and import paths. Python installers interpret version syntax and ordering through PEP 440. They cannot infer compatibility from business semantics. Document a specific compatibility policy for pre-1.0 releases."
    ],[
      py("batchmeter/src/batchmeter/__init__.py · bounded domain operation","\"\"\"Operations for batch counters.\"\"\"\n\nfrom collections.abc import Iterable\n\n\ndef total(counts: Iterable[int], *, limit: int = 10_000) -> int:\n    if limit < 1:\n        raise ValueError(\"limit must be positive\")\n    result = 0\n    for index, value in enumerate(counts):\n        if index >= limit:\n            raise ValueError(\"batch too large\")\n        if type(value) is not int or value < 0:\n            raise ValueError(\"expected a nonnegative integer\")\n        result += value\n    return result"),
      py("batchmeter/src/batchmeter/cli.py · installed entry point","import argparse\nfrom collections.abc import Sequence\n\nfrom batchmeter import total\n\n\ndef main(argv: Sequence[str] | None = None) -> int:\n    parser = argparse.ArgumentParser(prog=\"batchmeter\")\n    parser.add_argument(\"counts\", type=int, nargs=\"+\")\n    args = parser.parse_args(argv)\n    try:\n        print(total(args.counts))\n    except ValueError as error:\n        parser.error(str(error))\n    return 0\n\n\nif __name__ == \"__main__\":\n    raise SystemExit(main())"),
      shell("Build and smoke-test the wheel from a clean directory",`
uv build
python3.13 ../03/metadata_check.py
uv venv --python 3.13 .smoke
uv pip install --python .smoke/bin/python --no-index dist/*.whl
.smoke/bin/batchmeter 4 5 6
.smoke/bin/python -I -c 'import batchmeter; print(batchmeter.__file__)'
`),
      "The expected output is 15 followed by a site-packages path. Try a negative input and check for status 2. The API consumes any iterable and rejects an excessive count after reading the first extra element. The CLI parser already holds the full argument list, so this API bound is not an ingress byte limit.",
      toml("Private registry pattern · separate example for an organization-owned dependency",`
[[tool.uv.index]]
name = "internal"
url = "https://packages.example.org/simple"
explicit = true

[tool.uv.sources]
company-events = { index = "internal" }
`),
      "The reserved example domain illustrates source configuration for a project that already declares company-events. Substitute the approved registry and configure credentials through your deployment environment. Source selection in tool.uv is local to uv. Consumers of a published wheel need their own index policy."
    ],[
      "Combining unrelated public and private indexes with pip’s --extra-index-url can make a public package eligible for an internal name. Prefer one controlled proxy or explicit package-to-index routing. Test the resolver’s behavior with overlapping names in an isolated fixture.",
      "A successful import from the repository proves little about the wheel. Install it in a new environment and inspect package data, generated entry points and tracebacks. Never overwrite a published version in place. Produce a new release with traceable provenance."
    ],[
      ask("A wheel installs but its CLI is absent. Which two layers should you inspect?",
        "Check the distribution’s entry_points.txt and the project.scripts declaration, then locate the installer’s scripts directory and compare it with PATH. Run the launcher by absolute path to isolate shell configuration."),
      ask("A JSON field was renamed without changing a Python signature. Does it need compatibility planning?",
        "Yes if consumers rely on that serialized field. Support a transition period or version the format, publish migration guidance and exercise an older consumer against the candidate artifact. Decide the version increment from the published compatibility policy.")
    ]),


    // 5. Logging
    lesson([
      "A production log record is an event with a stable name and a deliberately small set of fields. A human may read it during an incident, and a query may count it across a million requests. Preserve field meaning across releases. Use a correlation ID to join related events across asynchronous work.",
      "Separate request context from the logger. A module logger can live for the process while each task has its own context. Set the identifier on entry and reset it in finally. Decide how downstream calls propagate it rather than trusting arbitrary inbound text."
    ],[
      "Logger.isEnabledFor checks the effective level before allocating an ordinary LogRecord. Python still evaluates function arguments before the call. A deferred format string avoids eagerly interpolating a message, but expensive computations need an explicit guard.",
      table(["Level or stage","Design choice"],
        ["DEBUG","Opt-in diagnostic detail. Guard expensive calculations and avoid sensitive payloads."],
        ["INFO","Stable operational milestones. Sample or aggregate high-volume success paths."],
        ["WARNING","Recoverable degradation with useful context, such as a fallback being used."],
        ["ERROR / CRITICAL","An operation failed, or the process cannot safely continue. Emit once at the boundary that knows the outcome."],
        ["Handler and formatter","Filter and enrich before encoding. Attach handlers once to avoid propagation duplicates."]),
      "When a record propagates to an ancestor, its handlers see the record directly. Ancestor logger levels and logger filters are not reapplied as a new logging call. Attach context to the record on the producing side. A QueueListener thread has a different context and cannot reconstruct the producer’s ContextVars later."
    ],[
      py("05/events.py · JSON output and correlation under interleaved tasks",`
import asyncio
from contextvars import ContextVar
from datetime import UTC, datetime
import io
import json
import logging

request_id = ContextVar[str]("request_id", default="-")

class ContextFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = request_id.get()
        return True

class EventJSON(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "event": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
            "count": getattr(record, "count", 0),
        }
        return json.dumps(payload, separators=(",", ":"), allow_nan=False)

async def process(log: logging.Logger, key: str, count: int) -> None:
    token = request_id.set(key)
    try:
        await asyncio.sleep(0)
        log.info("batch.accepted", extra={"count": count})
    finally:
        request_id.reset(token)

async def main() -> None:
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.addFilter(ContextFilter())
    handler.setFormatter(EventJSON())
    logger = logging.getLogger("batchmeter.events")
    logger.setLevel(logging.INFO)
    logger.propagate = False
    logger.addHandler(handler)
    try:
        async with asyncio.TaskGroup() as group:
            group.create_task(process(logger, "r-1", 8))
            group.create_task(process(logger, "r-2", 3))
    finally:
        logger.removeHandler(handler)
        handler.close()
    rows = [json.loads(line) for line in stream.getvalue().splitlines()]
    assert {r["request_id"]: r["count"] for r in rows} == {"r-1": 8, "r-2": 3}
    print(stream.getvalue(), end="")

if __name__ == "__main__":
    asyncio.run(main())
`),
      "The stream is in memory so a test can parse real JSON lines. At application startup replace it with your configured sink. The formatter projects an allowlist instead of serializing every attribute. It deliberately omits traceback text. Define separately reviewed exception fields if your incident policy requires them.",
      "structlog offers a processor chain for binding context, normalizing values and rendering JSON. The same ordering constraint applies: capture task-local values before moving records to a worker. Standard logging is sufficient for the schema above."
    ],[
      "A synchronous handler can block an event loop on disk or network I/O. A bounded QueueHandler decouples the caller but introduces a saturation policy. Measure queue age and drops and decide which records require a separate reliable channel. Never report queue overflow through that same full queue.",
      "Secret values can appear in URLs, exception text and free-form messages even when explicit fields are filtered. Keep event names controlled and test the rendered bytes. Avoid turning request IDs into metric labels because their cardinality grows with traffic."
    ],[
      ask("Why do all records carry a blank request ID after adding a logging queue?",
        "The filter may run in the listener thread after the producer context has disappeared. Attach the ID to the record before enqueueing. Test two overlapping tasks and verify the serialized output after the queue drains."),
      ask("A single failure appears three times in incident counts. How do you isolate the cause?",
        "Check whether multiple handlers receive the same propagated record or several layers log and re-raise. Assign one owner for the final failure event, use separate names for attempts and configure handlers centrally.")
    ]),

    // 6. Exceptions
    lesson([
      "An exception hierarchy communicates a recovery decision. A malformed record will remain malformed after a sleep. A temporary loss of connectivity may justify another attempt. A timeout after submission may leave the outcome unknown. Model those cases separately before adding a retry loop.",
      "Translate errors at boundaries where you know their meaning. A low-level TimeoutError alone cannot tell you whether a write is safe to repeat. Preserve its original traceback while attaching a stable application-level category."
    ],[
      "raise DomainError(...) from exc records an explicit __cause__. Raising while handling another exception normally attaches __context__. Using from None suppresses implicit context in the default display but does not guarantee that original exception data disappears. A bare raise preserves the active traceback.",
      "CPython 3.13 uses exception tables associated with the code object to locate handlers. Normal entry into a protected region is relatively cheap, while actually constructing and propagating exceptions can allocate tracebacks and retain frames. Avoid retaining exceptions in unbounded error queues.",
      table(["Failure class","Action","Guardrail"],
        ["Rejected input","Return a validation result or quarantine the record","Do not retry deterministic invalid data."],
        ["Transient read failure","Retry within an end-to-end budget","Cap attempts and time, add jitter and honor upstream limits."],
        ["Write outcome unknown","Check persisted status or replay with a stable idempotency key","Avoid a blind second write."],
        ["Invariant violation","Fail fast and alert the responsible owner","Preserve cause and revision without exposing sensitive data."]),
      "ExceptionGroup preserves a tree of independent failures. except* selects matching leaves while retaining subgroup structure. Several except* suites may execute for one group. Unmatched branches propagate. Do not mix ordinary except and except* clauses on the same try statement."
    ],[
      py("06/failures.py · translate individual errors and partition a batch",`
from collections.abc import Iterable

class BatchError(Exception):
    def __init__(self, record_id: int) -> None:
        self.record_id = record_id
        super().__init__(f"record {record_id}")

class Rejected(BatchError):
    pass

class RetryableRead(BatchError):
    pass

def decode(record_id: int, payload: bytes | None) -> int:
    if payload is None:
        raise RetryableRead(record_id)
    try:
        count = int(payload)
        if count < 0:
            raise ValueError("negative count")
        return count
    except ValueError as cause:
        raise Rejected(record_id) from cause

def inspect_batch(rows: Iterable[tuple[int, bytes | None]]) -> int:
    failures: list[BatchError] = []
    total = 0
    for key, value in rows:
        try:
            total += decode(key, value)
        except BatchError as failure:
            failures.append(failure)
    if failures:
        raise ExceptionGroup("batch incomplete", failures)
    return total

def ids(group: BaseExceptionGroup[BaseException]) -> list[int]:
    result: list[int] = []
    for failure in group.exceptions:
        if isinstance(failure, BaseExceptionGroup):
            result.extend(ids(failure))
        elif isinstance(failure, BatchError):
            result.append(failure.record_id)
    return result

invalid: list[int] = []
retry: list[int] = []
try:
    inspect_batch([(10, b"15"), (11, b"-1"), (12, None)])
except* Rejected as bad:
    invalid.extend(ids(bad))
except* RetryableRead as transient:
    retry.extend(ids(transient))
assert invalid == [11] and retry == [12]
assert inspect_batch([(10, b"15")]) == 15
print(invalid, retry)
`),
      "This example reports all expected failures in a bounded batch and returns a total only when every row succeeds. None simulates an unavailable read. Persist per-record outcomes before advancing a checkpoint. A real TaskGroup can cancel siblings before they finish, so absence from an exception group does not establish success."
    ],[
      "Catching Exception at every layer can convert programming defects into retries. Restrict catches to recoverable boundaries. CancelledError is a BaseException in asyncio. Run cleanup in finally and let cancellation propagate unless you have a specific supervision contract.",
      "Retries at three layers with three attempts each can generate up to 27 downstream attempts. Elect one retry owner. Bound the whole operation, including waits for connection permits and backoff. Never let an error raised by logging replace the original failure."
    ],[
      ask("Two validation failures and one storage timeout appear together. Should the entire batch be replayed?",
        "Partition failures by record and check commit state. Quarantine invalid input, reconcile uncertain writes and retry only eligible records. When the storage transaction guarantees atomic rollback, replay the corrected transaction under the same idempotency policy."),
      ask("Why does memory grow after adding a diagnostic history of exceptions?",
        "Exception tracebacks can own frames and request buffers. Store bounded sanitized summaries or traceback snapshots without locals. Verify that representative payloads become unreachable after a failed request.")
    ]),

    // 7. Configuration
    lesson([
      "Configuration separates decisions that change between deployments from code that should remain identical. Parse text once at the composition root, validate relationships and pass a typed snapshot to the service. Invalid settings should prevent readiness before opening a listener or starting workers.",
      "Separate ordinary configuration from credentials. The process may read credentials from an injected environment, a protected file or a secret manager. Each has different rotation and exposure rules. A masked representation is useful for debugging but cannot enforce who can read the value."
    ],[
      "os.environ exposes process settings as strings on ordinary platforms. A value such as 'false' is a nonempty string and therefore truthy if converted with bool directly. Parse through an explicit schema. Module-level reads bind values during import and can make tests or reloads order-dependent.",
      table(["Typical pydantic-settings source","Default priority without CLI or custom sources"],
        ["Constructor values","Highest of these sources. Useful for explicit composition and tests."],
        ["Process environment","Overrides dotenv, file secrets and defaults."],
        ["Configured dotenv","Development convenience. Disable when the deployment must ignore local files."],
        ["Configured secrets directory","Files can supply values if higher-priority sources do not override them."],
        ["Model defaults","Use only for safe fallbacks. Missing required secrets should fail."]),
      "In v2 BaseSettings lives in pydantic-settings. Environment sources parse selected complex values such as lists from JSON, then model validation checks field constraints and cross-field rules. Use a prefix to separate unrelated applications. A prefix does not guarantee unknown environment names are rejected."
    ],[
      py("07/settings_probe.py · validate a complete snapshot before startup",`
import os
from typing import Self
from unittest.mock import patch

from pydantic import Field, SecretStr, ValidationError, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="BATCH_", env_file=None, frozen=True, hide_input_in_errors=True
    )
    workers: int = Field(ge=1, le=128)
    connections: int = Field(ge=1, le=128)
    timeout_s: float = Field(default=3.0, gt=0, le=30)
    token: SecretStr = Field(min_length=1)

    @model_validator(mode="after")
    def validate_capacity(self) -> Self:
        if self.workers > self.connections:
            raise ValueError("worker count exceeds connection budget")
        if not self.token.get_secret_value().strip():
            raise ValueError("blank credential")
        return self

def load() -> Settings:
    try:
        return Settings()
    except ValidationError as exc:
        failures = [(item["loc"], item["type"])
                    for item in exc.errors(include_input=False, include_context=False)]
        raise RuntimeError(f"invalid startup settings: {failures}") from None

if __name__ == "__main__":
    values = {"BATCH_WORKERS": "3", "BATCH_CONNECTIONS": "4",
              "BATCH_TOKEN": "test-only-value"}
    with patch.dict(os.environ, values, clear=True):
        config = load()
        assert config.workers == 3
        print(config.model_dump(include={"workers", "connections", "timeout_s"}))
        os.environ["BATCH_WORKERS"] = "8"
        try:
            load()
        except RuntimeError as error:
            assert "test-only-value" not in str(error)
            print(error)
        else:
            raise AssertionError("invalid capacity accepted")
`),
      "Requires Pydantic v2 and pydantic-settings. The example clears the environment only inside an isolated test process. Its policy assigns one dedicated connection per worker. A multiplexed service may need a different relationship. The startup handler emits only error locations and categories and the operational output contains no credential."
    ],[
      "A model-level validation failure can embed a dictionary containing every supplied setting. hide_input_in_errors changes the displayed text. Structured errors can still include input, context or custom messages. Build an explicit safe projection and test the final emitted log record.",
      "Environment changes do not automatically refresh a constructed client. For live rotation, validate a complete replacement, construct and test its dependencies, atomically publish the new generation and drain the old clients before revocation. Retain a fallback plan if validation fails."
    ],[
      ask("A mounted credential changed but authentication still uses the old token. Which sources do you inspect?",
        "Look for a higher-priority environment or constructor value. Check when the settings object was created and whether the client copied the credential. Report only source identity and generation. Never print the value while diagnosing precedence."),
      ask("Should a missing production token fall back to an empty string to keep the pod healthy?",
        "Reject the invalid configuration before readiness. A dependency outage can have a separate degraded-mode policy. A missing required credential is a deployment error and should be visible without accepting work the service cannot process.")
    ]),

    // 8. Pydantic
    lesson([
      "A validation boundary turns untrusted bytes into a value that satisfies a declared contract. Decide explicitly whether to normalize, coerce or reject. An input model and an output model serve different audiences. The serialized representation is part of the public API.",
      "Make event routing deterministic with a discriminator. A stable kind field selects a known schema. This avoids guessing which union branch should accept a payload and produces more focused errors when a selected branch fails."
    ],[
      "Pydantic v2 constructs a core schema from annotations, field metadata and validators. pydantic-core implements much of validation and serialization in Rust. Python validators still cross back into the interpreter. Reuse TypeAdapter instances for stable types so schema construction stays off the record path.",
      table(["Decision","Effect"],
        ["Field validator before","Sees raw input. Narrow unknown types before transforming. Do not mutate shared input across union attempts."],
        ["Field validator after","Receives the validated field value. Suitable for normalization and local invariants."],
        ["Model validator after","Checks relationships once fields have been validated. Return the validated instance."],
        ["strict=True","Reduces coercion. JSON and Python inputs can differ for types such as dates because JSON lacks a date primitive."],
        ["extra='forbid'","Reject unknown fields. Coordinate additive schema changes across producers and consumers."],
        ["model_dump vs model_dump_json","Produce a Python representation or JSON text. TypeAdapter.dump_json returns bytes."]),
      "Serialization is a second contract. Python-mode output can contain non-JSON values. Choose explicit outbound fields, aliases and omission rules. A dump followed by successful validation tests representation consistency, not whether the underlying business event actually occurred."
    ],[
      py("08/events_v2.py · discriminate, validate and serialize two event types",String.raw`
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError
from pydantic import field_validator, model_validator

class Envelope(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True)
    event_id: str = Field(max_length=64)

    @field_validator("event_id")
    @classmethod
    def canonical_id(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("blank event ID")
        return value

class Created(Envelope):
    kind: Literal["created"]
    count: int = Field(ge=0)

class Changed(Envelope):
    kind: Literal["changed"]
    previous: int = Field(ge=0)
    current: int = Field(ge=0)

    @model_validator(mode="after")
    def different(self) -> Self:
        if self.previous == self.current:
            raise ValueError("no state change")
        return self

Event = Annotated[Created | Changed, Field(discriminator="kind")]
adapter = TypeAdapter(Event)

def decode(data: bytes) -> Created | Changed:
    if len(data) > 65_536:
        raise ValueError("payload too large")
    return adapter.validate_json(data, strict=True)

event = decode(b'{"kind":"created","event_id":" e7 ","count":3}')
assert event.event_id == "e7"
wire = adapter.dump_json(event)
assert decode(wire) == event
print(wire.decode())
for raw in (
    b'{"kind":"created","event_id":"e1","count":"3"}',
    b'{"kind":"changed","event_id":"e2","previous":2,"current":2}',
    b'{"kind":"removed","event_id":"e3"}',
):
    try:
        decode(raw)
    except ValidationError as failure:
        print(failure.errors(include_input=False)[0]["type"])
    else:
        raise AssertionError("bad record accepted")
`),
      "Expect a normalized event ID and three different rejection categories. Validate the body size before buffering a network upload as well as at this function boundary. The same adapter handles both serialization and parsing. Measure throughput across valid, invalid and unusually large records separately."
    ],[
      "model_construct skips ordinary validation. Use it only with an explicit trusted-data invariant and evidence that it improves performance. model_copy(update=...) also trusts replacement data. Validate a newly assembled mapping when updates come from external callers.",
      "A frozen model can contain mutable children. Revalidation of previously constructed instances is configurable. Do not assume validation happened again at every nesting boundary. Python wrap validators, per-request adapter creation and repeated JSON conversions can dominate the cost of a small schema."
    ],[
      ask("A producer adds a field and a strict consumer starts rejecting records. What should the rollout have done?",
        "Choose an explicit additive-field policy. Roll out a compatible consumer before the producer, or publish a versioned schema and route by version. Track rejection counts by schema and retain a replay path for rejected records."),
      ask("Can you replace validation with model_construct to double throughput?",
        "Benchmark the actual schema including invalid records and Python hooks. First reuse adapters and eliminate redundant decoding. Bypass validation only for data already proven equivalent at a trusted boundary, with tests that enforce the assumption.")
    ]),


    // 9. Pytest
    lesson([
      "A reliable test suite makes ownership and failure boundaries observable. Give every test control over the inputs that can affect its outcome. Share costly infrastructure only when you can reset state between examples. Parameterize business cases so a failing assertion identifies the exact contract that broke.",
      "Use the same installed package your consumers use. Keep fast domain tests independent of the shell and add a small number of integration tests that exercise argument parsing, environment and exit codes across a real process boundary."
    ],[
      "Pytest collects test items and resolves fixtures by name into a dependency graph. Higher-scoped fixtures, explicit dependencies and autouse rules influence setup order. Definition order is not a reliable scheduling mechanism. A fixture value is normally cached for its scope and parameter selection.",
      table(["Fixture scope","Good use","Isolation hazard"],
        ["function","Fresh mutable data, temporary paths and per-test state","Heavy startup multiplied by every case."],
        ["class / module / package","Read-only fixtures or shared infrastructure with a reset policy","Mutation can make outcomes depend on order."],
        ["session","Expensive immutable configuration or service bootstrap","Parallel worker processes can each build their own session fixture."],
        ["async fixture loop scope","Lifetime of the event loop supporting a resource","A cached resource must not outlive its loop. Use compatible scopes for consumers."]),
      "A yield fixture registers teardown around the yielded value. If setup fails before yield, code after yield does not run. Use a context manager or ExitStack around partially acquired resources. Put reusable local fixtures in the nearest conftest.py. Avoid importing conftest directly. Register markers and enforce strict spelling.",
      "In pytest-asyncio strict mode, mark async tests explicitly and declare async fixtures with pytest_asyncio.fixture. The example relies on function-scoped isolation. Test synchronization through actual completion signals instead of arbitrary sleep intervals."
    ],[
      py("batchmeter/tests/conftest.py · private workspace and async queue",`
import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
import pytest_asyncio


@pytest.fixture
def counter_file(tmp_path: Path) -> Path:
    path = tmp_path / "counts.txt"
    path.write_text("3 5 8", encoding="utf-8")
    return path


@pytest_asyncio.fixture
async def counts() -> AsyncIterator[asyncio.Queue[int]]:
    queue: asyncio.Queue[int] = asyncio.Queue(maxsize=3)
    for value in (3, 5, 8):
        queue.put_nowait(value)
    try:
        yield queue
    finally:
        queue.shutdown(immediate=True)
`),
      py("batchmeter/tests/test_counts.py · table-driven API and CLI contracts",`
import asyncio
import subprocess
import sys
from pathlib import Path

import pytest

from batchmeter import total


@pytest.mark.parametrize(
    ("values", "expected"),
    [([], 0), ([3, 5, 8], 16), ([0], 0)],
    ids=["empty", "batch", "zero"],
)
def test_total(values: list[int], expected: int) -> None:
    assert total(iter(values)) == expected


@pytest.mark.parametrize("bad", [[-1], [True]], ids=["negative", "boolean"])
def test_invalid(bad: list[int]) -> None:
    with pytest.raises(ValueError, match="nonnegative"):
        total(bad)


def test_limit() -> None:
    with pytest.raises(ValueError, match="too large"):
        total(range(3), limit=2)


@pytest.mark.asyncio
async def test_queue(counts: asyncio.Queue[int]) -> None:
    values: list[int] = []
    async with asyncio.timeout(2):
        for _ in range(3):
            values.append(await counts.get())
            counts.task_done()
        await counts.join()
    assert total(values) == 16


@pytest.mark.integration
def test_command(counter_file: Path) -> None:
    args = counter_file.read_text(encoding="utf-8").split()
    result = subprocess.run(
        [sys.executable, "-I", "-m", "batchmeter.cli", *args],
        capture_output=True,
        text=True,
        cwd=counter_file.parent,
        timeout=5,
        check=True,
    )
    assert result.stdout.strip() == "16"
`),
      shell("Run in the shared project · dedicated test environment",`
uv venv --python 3.13 .test-env
uv pip install --python .test-env/bin/python dist/*.whl pytest pytest-asyncio
.test-env/bin/python -m pytest -q
.test-env/bin/python -m pytest -m integration -q
`),
      "Build the wheel first. This exercise uses Python 3.13’s asyncio.Queue.shutdown to clean up a fixture after each test. The subprocess starts in a temporary directory and uses the installed package. Run batchmeter itself as a separate smoke test to verify the generated script. The installation commands are for local exploration. Pin the tool environment for CI."
    ],[
      "A test that uses the same serializer for both the expected and actual value can reproduce the same bug twice. Use independently specified wire examples. A shared mutable parameter instance can also leak state because pytest passes parameter objects through without copying them.",
      "An unregistered marker can cause a CI selection mistake. Make unknown markers fatal, inspect collection and ensure a required test job fails when it collects no tests. Do not solve a flaky asynchronous test by extending sleeps before checking fixture lifetime and cancellation."
    ],[
      ask("Tests pass alone and fail in the suite with an event-loop-closed error. What do you inspect?",
        "Trace where the client was created and which loop owns it. A broad fixture may cache a resource bound to an earlier function loop. Align the resource and loop scopes, await teardown and rerun in several orders."),
      ask("How do you know a release wheel is tested instead of the checkout?",
        "Install into a fresh environment, run from outside the source tree and inspect the imported path. Avoid test-only sys.path changes. Test both the import and the generated launcher because they cover different packaging failures.")
    ]),

    // 10. Mocking
    lesson([
      "A test double lets you control a boundary. A stub supplies answers, a mock records interactions and a fake implements a small working version of a dependency. Choose the least elaborate double that can expose the failure you care about.",
      "An interaction assertion is justified when the interaction is the contract, such as making exactly one submission after a permanent rejection. When callers care only about the returned total, asserting a private helper’s exact invocation sequence makes routine refactoring expensive."
    ],[
      "patch temporarily replaces a binding. If a module uses from client import send, the consuming module binds its own send name. Replacing client.send later leaves that alias untouched. Patch the name looked up by the code under test or inject the collaborator explicitly.",
      table(["Technique","What it catches","What can still fail"],
        ["autospec=True","Signature mistakes and many nonexistent attributes on the original object","A valid call can still violate a real service’s behavior."],
        ["spec_set=True","Access or assignment to unknown names","Attributes created dynamically in __init__ may not be visible on the class."],
        ["AsyncMock","Records awaiting separately from merely calling","A configured return value may conceal incorrect cancellation or streaming behavior."],
        ["pytest monkeypatch","Scoped changes to environment, attributes, mappings and paths","Process-wide changes can affect concurrently running threads."],
        ["Stateful fake","Sequences such as duplicate writes, conflicts and retries","Durability and cross-process isolation need real integration tests."]),
      "Autospeccing functions can preserve descriptor binding and argument checks. Introspection itself can traverse descriptors on a live object. Prefer a small interface or an inert instance when real property access would open a resource. Use side_effect to model a sequence of outcomes deliberately."
    ],[
      py("10/submissions.py · retry only an explicitly idempotent boundary",`
from collections.abc import Callable
from unittest.mock import call, patch
import sys

class ReceiptStore:
    def __init__(self) -> None:
        self.rows: dict[str, bytes] = {}

    def send(self, key: str, payload: bytes) -> str:
        existing = self.rows.setdefault(key, payload)
        if existing != payload:
            raise ValueError("conflicting replay")
        return key

store = ReceiptStore()
send = store.send

def submit(key: str, payload: bytes) -> str:
    try:
        return send(key, payload)
    except TimeoutError:
        return send(key, payload)

def ambiguous(real: Callable[[str, bytes], str]) -> Callable[[str, bytes], str]:
    first = True

    def invoke(key: str, payload: bytes) -> str:
        nonlocal first
        receipt = real(key, payload)
        if first:
            first = False
            raise TimeoutError("acknowledgement lost")
        return receipt

    return invoke

if __name__ == "__main__":
    fake = ReceiptStore()
    with patch.object(sys.modules[__name__], "send", autospec=True) as spy:
        spy.side_effect = ambiguous(fake.send)
        assert submit("order-4", b"paid") == "order-4"
        assert spy.call_args_list == [call("order-4", b"paid")] * 2
        assert fake.rows == {"order-4": b"paid"}
        try:
            submit("order-4", b"cancelled")
        except ValueError:
            assert spy.call_count == 3
        else:
            raise AssertionError("conflict was ignored")
    print("one write, one replay, one rejected conflict")
`),
      "The first call writes before reporting a timeout. The retry uses the original key. The fake verifies that one value survives. The spy proves the conflict was not retried. The module holds a bound method alias and the test replaces that exact alias. This deterministic single-process fake models neither a durable database nor real network failures.",
      py("batchmeter/tests/test_environment.py · reversible configuration override",`
import os

import pytest


def selected_limit() -> int:
    return int(os.environ.get("BATCH_LIMIT", "100"))


def test_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BATCH_LIMIT", raising=False)
    assert selected_limit() == 100
    with monkeypatch.context() as local:
        local.setenv("BATCH_LIMIT", "7")
        assert selected_limit() == 7
    assert selected_limit() == 100
`),
      "The small environment example focuses on restoration. In a service, test the actual configuration boundary using the same method. Code that cached a value at import time will not observe later environment changes. Inject settings or test startup in a subprocess."
    ],[
      "A default MagicMock creates child mocks lazily. A misspelled method can appear to succeed and its return value may behave truthily. Constrain the interface, use concrete return values and include a negative test for the business rule.",
      "Do not simulate a database by mocking every cursor call. An in-memory fake can cover application semantics and a temporary real database can test transaction behavior. Keep a small contract suite shared between the real adapter and the fake."
    ],[
      ask("An async publisher was called once but nothing was sent. Why did the assertion pass?",
        "Calling an async function creates a coroutine. Check assert_awaited_once_with on an AsyncMock and verify an observable effect in an integration test. Treat unawaited coroutine warnings as defects."),
      ask("The unit test succeeds after a lost response, but production writes twice. What must the fake model?",
        "Simulate a completed write followed by an acknowledgement failure. Check that the same operation ID is reused and conflicting payloads are rejected. Verify the durable uniqueness rule under real concurrent requests as well.")
    ]),

    // 11. Ruff
    lesson([
      "A formatter chooses a consistent representation. A linter checks selected code properties. Import sorting is a separate transformation even when one executable performs all three. Make the repository’s policy reproducible and have CI check it without rewriting the checkout.",
      "During migration, separate mechanical edits from behavior-changing fixes. First capture the existing rules, exclusions and supported runtime. Then apply formatting in a dedicated change and enable stricter rules in reviewed groups."
    ],[
      "Ruff performs static source analysis and formatting outside the Python interpreter. It does not import the application to execute a linter rule. target-version influences which syntax and upgrades are appropriate. It is separate from the interpreter used to run tests.",
      table(["Rule family or tool","Purpose in this project"],
        ["E4, E7, E9 and F","Catch selected style problems, undefined names and unused imports."],
        ["I","Import grouping and sorting. Apply through ruff check --fix."],
        ["B","Common bug patterns such as problematic defaults and exception handling."],
        ["UP","Modernize constructs allowed by the configured target version."],
        ["ruff format","Apply consistent formatting. It does not sort imports or guarantee every lint rule will pass."]),
      "Ruff can consolidate much of a Flake8, isort and Black workflow. Compare the actual plugin list before removal. A third-party Flake8 plugin may have no equivalent. A Black-compatible style goal does not imply byte-identical output on every file. Select one formatter as the final authority."
    ],[
      shell("batchmeter/quality.sh · read-only CI gate from the package root",`
#!/bin/sh
set -eu
uv lock --check
ruff check src tests
ruff format --check src tests
mypy src
pyright
python -m pytest -q
`),
      "Use a prepared tool environment with the current wheel installed. The project’s complete Ruff settings are in Lesson 3. This gate intentionally stops on the first failed command. Run independent checks as separate CI jobs when you need all diagnostics at once.",
      code("batchmeter/.pre-commit-config.yaml · use project-provisioned tools","yaml",`
repos:
  - repo: local
    hooks:
      - id: batch-lint
        name: Ruff lint
        language: system
        entry: ruff check --fix
        types_or: [python, pyi]
      - id: batch-format
        name: Ruff format
        language: system
        entry: ruff format
        types_or: [python, pyi]
`),
      shell("Developer workflow · review modifications before committing",`
ruff check --show-settings src/batchmeter/cli.py
ruff check --fix src tests
ruff format src tests
ruff check src tests
ruff format --check src tests
`),
      "The local pre-commit hooks depend on the same Ruff executable being on PATH. Pin the tool environment in a real repository, initialize the hook in the Git root and run pre-commit run --all-files before rollout. A hook that changes staged files requires review and restaging."
    ],[
      "An unused import may perform registration or expose a documented API. Make re-exports explicit and replace implicit side effects with deliberate setup when possible. Avoid broad automatic unsafe fixes. Inspect diffs and run behavioral tests after migration.",
      "Nested projects can select different configurations depending on the nearest config file and invocation. Inspect effective settings for the failing file, compare versions and check exclusions. Keep narrow, documented noqa exceptions and remove them when the reason disappears."
    ],[
      ask("CI keeps alternating between two formats. Which evidence should you collect?",
        "List every formatter and import sorter run by editors, hooks and CI, their exact versions and configuration roots. Reproduce the sequence twice on a clean checkout. A stable pipeline produces no changes on the second pass."),
      ask("Should a legacy repository enable every available rule on day one?",
        "Start with high-confidence correctness rules, review the baseline and stage additional groups. Separate mechanical churn from semantic changes. Record which existing plugin checks are still required and assign owners for exceptions.")
    ]),


    // 12. Static type checking
    lesson([
      "A static checker evaluates the promises your signatures make to other code. A runtime validator checks particular values. Use both at an external boundary. Unknown input should become a checked value before it reaches a typed core. Unchecked Any values can make apparently strict code accept almost anything.",
      "Introduce strictness along a useful boundary such as a new adapter or domain package. Type its public functions, close untyped dependency gaps and then expand to callers. Measure remaining unchecked edges rather than celebrating the number of annotations."
    ],[
      "mypy and Pyright build semantic models of source and imported symbols without executing ordinary application logic. They differ in inference, narrowing, treatment of unknown types and configuration. Set the Python target explicitly. For a library, check at least the oldest supported version and test the runtime separately.",
      table(["Mechanism","Useful behavior","Review concern"],
        ["mypy strict","Enables a collection of stricter flags whose membership may change across releases.","Pin the checker and review changes on upgrade. Explicit Any can still enter."],
        ["Pyright strict","Enables diagnostics for unknown or insufficiently specified types and other unsafe operations.","Ensure it resolves the intended virtual environment and stub paths."],
        [".pyi stub","Defines a static interface for a module without requiring implementation annotations.","An adjacent stub normally takes precedence for checking. It can drift from runtime."],
        ["py.typed","Signals that an installed package supplies type information under PEP 561.","Check that the file ships in the wheel."],
        ["object, narrowing and cast","Narrowing can establish a type through executable checks. cast only tells a checker what to assume.","Require a real invariant at the trust boundary."]),
      "When a legacy package has no useful type information, expose a narrow adapter. A stub returning object forces downstream validation. A stub claiming int for unverified JSON merely hides the defect. For a wide SDK, model the slice your application consumes and test it against the installed version."
    ],[
      py("12/legacy_feed.py · runtime provider",`
def read(key: str, /) -> object:
    data: dict[str, object] = {"accepted": 12, "rejected": "4", "flag": True}
    return data.get(key)
`),
      py("12/legacy_feed.pyi · conservative static boundary",`
def read(key: str, /) -> object: ...
`),
      py("12/checked_feed.py · narrow before doing arithmetic",`
from legacy_feed import read

def checked_count(key: str) -> int:
    raw = read(key)
    if type(raw) is not int or raw < 0:
        raise ValueError(f"invalid count for {key}")
    return raw

if __name__ == "__main__":
    assert checked_count("accepted") == 12
    for name in ("rejected", "flag", "missing"):
        try:
            checked_count(name)
        except ValueError:
            print("rejected", name)
        else:
            raise AssertionError("invalid data passed")
`),
      shell("Run from examples/module4/12 with both checkers installed",`
python3.13 checked_feed.py
mypy --strict --python-version 3.13 checked_feed.py
pyright --pythonversion 3.13 checked_feed.py
python -m mypy.stubtest legacy_feed
`),
      "The neighboring .pyi is an executable contract only in the sense that a checker consumes it. Its ellipsis is the standard stub syntax. Python imports the .py implementation. stubtest compares runtime interface details, but the three negative cases are what expose the data mismatch.",
      toml("Incremental mypy configuration · alternative for a larger legacy repository",`
[tool.mypy]
python_version = "3.13"
check_untyped_defs = true
warn_unused_ignores = true
warn_redundant_casts = true

[[tool.mypy.overrides]]
module = ["billing.domain.*", "billing.adapters.*"]
disallow_untyped_defs = true
disallow_any_generics = true
warn_return_any = true
`),
      "Use this as a separate policy example. Do not append a duplicate tool.mypy table to the shared package. In Pyright, begin with a baseline typeCheckingMode and a strict list of selected paths. Keep a single primary checker if two independent policies do not add enough value."
    ],[
      "Broad ignore_missing_imports can turn a dependency into Any and remove checking downstream. Prefer a targeted stub, a deliberately narrow Protocol or a documented module-specific exception. Include error codes in suppressions and reject stale ones where supported.",
      "A TYPE_CHECKING-only import avoids runtime cycles but may break annotation introspection at runtime. Test frameworks that resolve get_type_hints or generate schemas. Static success cannot prove transactional behavior, cancellation safety or compatibility with the installed native extension."
    ],[
      ask("A strict module accepts an impossible operation and CI stays green. Where might the type information have disappeared?",
        "Use reveal_type at the boundary and trace the first Any or Unknown. Inspect ignored imports, untyped decorators and broad casts. Fix the producer signature or encapsulate the dependency in a checked adapter."),
      ask("The package checks cleanly in the repository, yet consumers see missing type information. What should release tests verify?",
        "Inspect the built wheel for py.typed and expected stub files. Install it into a fresh downstream project and type-check a positive and a deliberately invalid usage. Verify which module path and interpreter the checker resolved.")
    ]),

    // 13. Dependency management
    lesson([
      "Dependency management is a release process. Keep track of requested packages, resolved transitive versions, the exact artifacts installed and the runtime environment that executes them. Those views answer different questions when a security advisory or a compatibility regression appears.",
      "Applications commonly ship a tested lock. Libraries publish compatible dependency ranges so downstream applications can resolve a shared graph. A library can still lock its own test environment. Avoid turning every incidental test dependency into a mandatory runtime constraint."
    ],[
      table(["Evidence","Question it answers","What remains unknown"],
        ["Project metadata","Which runtime and optional requirements did the author request?","Which version and file actually won resolution?"],
        ["Lock plus markers","Which dependency candidates were selected for supported targets?","Which subset was installed in this image?"],
        ["Artifact hashes","Do the downloaded bytes match reviewed expected bytes?","Was the original artifact trustworthy and free of vulnerabilities?"],
        ["Installed inventory or SBOM","Which packages and versions are present in a particular build?","Is a vulnerable path reachable and is the advisory database complete?"],
        ["Advisory scan","Which known issues match the scanned components today?","Unknown vulnerabilities and unrelated OS packages need separate coverage."]),
      "Resolve and review direct and transitive changes. Inspect which parent introduced a vulnerable leaf, which version constraint blocks an update and whether multiple platform markers select different versions. Build dependencies can execute during packaging even when absent from the final environment. Track the build image as well as runtime.",
      "Dependabot and Renovate can propose updates to supported manifests and lockfiles. Configure one owner per file, group low-risk related updates, keep major changes reviewable and route security alerts for prompt triage. Automated proposals still require artifact tests and an accountable reviewer."
    ],[
      py("13/inventory.py · deterministic inventory of the current interpreter",`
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
`),
      "Run the inventory with the deployment interpreter. The output deliberately omits paths and index URLs. Duplicate visible distribution names fail this laboratory policy because they make origin ambiguous. This compact report is not a full SBOM. It omits artifact digests, OS libraries, provenance and dependency edges.",
      py("13/wheel_pin.py · create a local hash pin for the reviewed lab wheel",`
from hashlib import file_digest
from pathlib import Path

dist = Path(__file__).resolve().parents[1] / "batchmeter" / "dist"
wheel = dist / "batchmeter-0.1.0-py3-none-any.whl"
with wheel.open("rb") as stream:
    digest = file_digest(stream, "sha256").hexdigest()
print(f"batchmeter==0.1.0 --hash=sha256:{digest}")
`),
      shell("From batchmeter · controlled installation and dependency inspection",`
python3.13 ../13/wheel_pin.py > reviewed.txt
uv venv --python 3.13 .audit-env
uv pip install --python .audit-env/bin/python --no-index --find-links dist --require-hashes -r reviewed.txt
uv pip check --python .audit-env/bin/python
.audit-env/bin/python ../13/inventory.py
uv tree --locked
`),
      "The shared package has no runtime dependencies, so a single hash pin suffices here. For a real dependency graph pin every transitive requirement and supply all allowed artifact hashes for the chosen target. Generate hashes from trusted reviewed inputs and retain the approved manifest separately. Regenerating it from an untrusted download during deployment defeats the check.",
      shell("Optional online scan · for a reviewed, fully pinned third-party requirements export",`
uv export --locked --no-dev --no-emit-project --format requirements-txt -o runtime.txt
pip-audit --require-hashes -r runtime.txt
`),
      "The lab’s third-party runtime export is empty. A clean result on that file says nothing about the application’s own code. For a real service, review the package names sent to the advisory service, audit each deployment target and scan system and image dependencies separately. A scan can require network access. Treat a failed scan differently from a completed scan with no known findings."
    ],[
      "When a transitive CVE appears, establish the deployed version, affected configuration, reachable feature and available fix. Prefer updating the introducing package or a compatible leaf through resolution. Do not force a version outside supported ranges without evidence. Rebuild, retest and roll out with a rollback plan.",
      "A scanner exception needs an advisory ID, rationale, accountable owner and expiry. Re-evaluate when dependencies or deployment conditions change. A lock file freezes choices, not advisory knowledge. Rescan shipped versions on a schedule even when application source is unchanged.",
      "A private package name can be disclosed through public registry or advisory queries. Enforce approved sources and credential handling, avoid secrets in lockfiles or image layers and separate build permissions from runtime permissions."
    ],[
      ask("A critical issue affects a transitive library, but the only fixed version conflicts with an SDK pin. What is the release plan?",
        "Identify the dependency path and affected production feature. Look for a patched SDK, compatible backport or temporary feature restriction. Test the candidate against the real adapter and record time-limited mitigation and ownership until a supported fix ships."),
      ask("Two builds have the same lock and different wheel hashes. Does that establish tampering?",
        "No. Compare the exact selected artifact, platform, index, build inputs and whether either build compiled from an sdist. Investigate timestamps, compiler versions and generated metadata. Quarantine unexpected artifacts until provenance and expected hashes are reconciled.")
    ])
  ]);
})();

