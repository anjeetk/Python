/* PulseFlow · source and stage excerpts are embedded for offline use. */
PythonGuide.register(5, [
  {
    "sections": [
      [
        "Build an asynchronous telemetry processor that survives duplicate input, transient write failures and interrupted runs. Feed it JSON Lines records. It validates signed integer readings, computes the sum of their squares and persists one canonical event per event ID. The input file remains the recovery source.",
        {
          "note": "Open the pulseflow directory from the complete ZIP or the separate project bundle. The architecture diagram and source listings work offline. Running the Python project requires CPython 3.13+, Pydantic v2 and a local disk. The first uv sync normally needs package-index access."
        },
        {
          "heading": "Follow one record"
        },
        "Select a stage to see the exact Python implementation and its failure behavior. Choose a scenario to highlight the stages on that route. Solid arrows lead toward the sink. Dashed arrows divert failed records to the dead-letter queue (DLQ). An interrupted source is replayed from its beginning.",
        {
          "lab": "pipeline"
        },
        {
          "heading": "What counts as success?"
        },
        "Suppose the source contains meter-1 with [3, 4], meter-2 with [−2, 0, 2], then meter-1 again. The resulting energy values are 25 and 8. There are three input observations but only two canonical events. A run against an empty database reports two stored and one duplicate. A replay reports three duplicates.",
        {
          "table": [
            [
              "Boundary",
              "Guaranteed here",
              "Outside the guarantee"
            ],
            [
              "Source",
              "Each run reads a regular immutable file from the beginning with a 65,536-byte line cap.",
              "No broker offsets, distributed ownership or automatic supervisor restart."
            ],
            [
              "Memory",
              "Bounded admission and fixed worker and sink concurrency.",
              "Decoded objects, process copies, thread work and SQLite buffers consume additional memory."
            ],
            [
              "Storage",
              "One committed canonical body per event ID in a SQLite database.",
              "No global exactly-once guarantee for external side effects."
            ],
            [
              "Rejection",
              "Ordinary invalid input and exhausted delivery create durable outcomes when the store is available.",
              "If the entire disk is unavailable the DLQ cannot rescue the write. Replay from the source is required."
            ]
          ]
        },
        "An application-level duplicate differs from a replayed line. Event identity uses event_id. The line identity uses a fingerprint and line number. Use one database per immutable dataset. Reordering or editing a file changes line identities, and two unrelated datasets can share an identical line at the same position."
      ],
      [
        {
          "heading": "Bound the work before scheduling it"
        },
        "The producer reads physical lines in a thread and awaits admission to one asyncio.Queue. A TaskGroup owns a fixed number of long-lived workers. A separate BoundedSemaphore caps writes to the healthy sink. The queue, workers and permit count constrain different resources.",
        "With capacity 64, four workers and one producer, up to 69 raw records can be held along this path. At 65,536 bytes each that is roughly 4.31 MiB of raw lines. This estimate excludes parsing, serialization, pending native operations and Python object overhead. A smaller queue shortens the overload signal. It cannot fix sustained input above sink capacity.",
        "The source reads at most one byte over the allowed size to detect overflow. An oversized line is fatal. Splitting it would create false records and sending the entire line to the DLQ would defeat the bound. Ordinary malformed lines within the limit are safe to quarantine.",
        {
          "heading": "Separate retry, overload and data failure"
        },
        {
          "table": [
            [
              "Condition",
              "Action",
              "Result"
            ],
            [
              "ValidationError",
              "Skip computation and delivery",
              "invalid"
            ],
            [
              "Same event ID and canonical body",
              "Reuse the committed event",
              "duplicate"
            ],
            [
              "Same ID with a different body",
              "Preserve the first commit and record the conflict",
              "conflicting_id"
            ],
            [
              "SQLite busy or locked, or an attempt timeout",
              "Retry within the attempt count unless the circuit opens",
              "exhausted if all attempts fail"
            ],
            [
              "Open circuit or a competing recovery probe",
              "Avoid a normal sink call",
              "circuit_open"
            ],
            [
              "Unexpected worker or DLQ exception",
              "Fail the TaskGroup and retain the original input",
              "Fatal run, replay required"
            ]
          ]
        },
        "The default retry policy permits three attempts per delivery. With full jitter, sleep is selected uniformly between zero and min(cap, base × 2^i), with i starting at zero. For the defaults the two maximum sleeps are 50 ms and 100 ms. The three-second timeout covers an attempt after semaphore admission. It is not a nine-second request deadline. Queue waits, permit waits, logging and cleanup can add time.",
        "Breaker state belongs to the event-loop thread. admit and finish never suspend, so selection of a half-open probe is indivisible on this loop. Five consecutive failed attempts open the circuit for two seconds. Completion order defines consecutive failures. Each transition invalidates older tickets. A cancelled probe reopens the circuit instead of occupying it forever.",
        {
          "heading": "Commit, crash and replay"
        },
        "BEGIN IMMEDIATE obtains write access before checking existing state. The event and its line outcome commit together. The DLQ is a view over non-success outcomes. A replay that finally succeeds replaces the transient outcome. A late rejection cannot demote a recorded success. There is no separate offset transaction that could get ahead of durable storage.",
        "A timeout around asyncio.to_thread stops the await, but the SQLite operation may still commit. A late success can supersede a rejection. The database is authoritative when a summary and final state differ. A production remote sink needs equivalent idempotency and reconciliation. A transactional outbox is appropriate for external publication.",
        {
          "heading": "Drain in dependency order"
        },
        "SIGINT or SIGTERM requests a stop on the loop. The producer stops reading after any in-progress admission. Each worker pairs get with task_done even on exception. Once join completes, the supervisor sends one sentinel per worker. TaskGroup exit observes all worker completions. A failed worker interrupts the parent waiting on join. A successful queue accounting operation alone does not prove persistence.",
        "An interrupt produces status 130 after a successful drain. If the grace interval expires, cancellation requests propagate through the pipeline. Running native work or process shutdown can outlive the interval. Keep the immutable source until outcomes have been verified and use an external hard deadline when required."
      ],
      [
        {
          "heading": "Run the reference project"
        },
        "Start in the pulseflow directory. The project supplies a src package, PEP 621 metadata, uv development dependencies, strict checker configuration, fixtures, tests, wheel and source archive. The first sync resolves external packages and writes uv.lock. Review it before using the locked commands in a deployment.",
        {
          "caption": "Python 3.13 · run against a fresh database",
          "lang": "bash",
          "code": "uv sync --python 3.13\nuv run --locked pulseflow examples/events.jsonl --db run.sqlite3 --verbose\nuv run --locked pulseflow examples/events.jsonl --db run.sqlite3\nuv run --locked pulseflow examples/invalid.jsonl --db run.sqlite3"
        },
        "Expect exit 2 on the last command. It deliberately sends three invalid records to quarantine. Exit 0 means all records succeeded or were duplicates. A fatal operational failure returns a nonzero status. Argument errors also use exit 2. Inspect the JSON summary and stderr before classifying the outcome.",
        {
          "caption": "Inspect the committed state without printing raw DLQ payloads",
          "lang": "python",
          "code": "from contextlib import closing\nimport sqlite3\n\nwith closing(sqlite3.connect(\"run.sqlite3\")) as db:\n    for row in db.execute(\"SELECT event_id, energy FROM events ORDER BY event_id\"):\n        print(row)\n    print(db.execute(\"SELECT reason, count(*) FROM dlq GROUP BY reason\").fetchall())\n    print(db.execute(\"PRAGMA integrity_check\").fetchone())"
        },
        {
          "heading": "Read the complete implementation"
        },
        "Every file below is included verbatim from the runnable project. Start with engine.py and follow the dependencies. The worker uses a ContextVar for the line trace. The optional process pool receives only the immutable sample tuple. It never receives a connection or an event loop.",
        {
          "question": "pyproject.toml",
          "answer": [
            {
              "caption": "pyproject.toml",
              "lang": "toml",
              "code": "[build-system]\nrequires = [\"uv_build>=0.13.15,<0.14\"]\nbuild-backend = \"uv_build\"\n\n[project]\nname = \"pulseflow-guide\"\nversion = \"1.0.0\"\ndescription = \"Bounded asynchronous JSONL ingestion with replayable SQLite outcomes\"\nreadme = \"README.md\"\nrequires-python = \">=3.13\"\ndependencies = [\"pydantic>=2.10,<3\"]\n\n[project.scripts]\npulseflow = \"pulseflow.cli:main\"\npulseflow-bench = \"pulseflow.bench:main\"\n\n[dependency-groups]\ndev = [\"pytest>=8.3\", \"pytest-asyncio>=1\", \"ruff>=0.11\", \"mypy>=1.15\"]\n\n[tool.uv.build-backend]\nmodule-name = \"pulseflow\"\n\n[tool.ruff]\ntarget-version = \"py313\"\nline-length = 96\n\n[tool.ruff.lint]\nselect = [\"E4\", \"E7\", \"E9\", \"F\", \"I\", \"B\", \"UP\"]\n\n[tool.mypy]\nstrict = true\npython_version = \"3.13\"\nplugins = [\"pydantic.mypy\"]\n\n[tool.pytest.ini_options]\ntestpaths = [\"tests\"]\nasyncio_mode = \"strict\"\naddopts = \"-ra --strict-config --strict-markers\""
            }
          ]
        },
        {
          "question": "src/pulseflow/__init__.py",
          "answer": [
            {
              "caption": "src/pulseflow/__init__.py",
              "lang": "python",
              "code": "\"\"\"PulseFlow reference implementation.\"\"\""
            }
          ]
        },
        {
          "question": "src/pulseflow/model.py",
          "answer": [
            {
              "caption": "src/pulseflow/model.py",
              "lang": "python",
              "code": "import asyncio\nimport hashlib\nfrom collections.abc import AsyncIterator\nfrom dataclasses import dataclass\nfrom pathlib import Path\nfrom typing import Annotated\n\nfrom pydantic import BaseModel, ConfigDict, Field\n\nMAX_LINE = 65_536\nReading = Annotated[int, Field(ge=-1_000_000, le=1_000_000)]\n\n\nclass Event(BaseModel):\n    model_config = ConfigDict(strict=True, frozen=True, extra=\"forbid\")\n    event_id: str = Field(pattern=r\"^[a-zA-Z0-9_-]{1,80}$\")\n    samples: tuple[Reading, ...] = Field(min_length=1, max_length=4096)\n\n\n@dataclass(frozen=True, slots=True)\nclass Record:\n    key: str\n    raw: bytes\n\n\nasync def read_jsonl(path: Path, stop: asyncio.Event) -> AsyncIterator[Record]:\n    \"\"\"Require a regular immutable input file. Include newline in the byte limit.\"\"\"\n    if not path.is_file():\n        raise ValueError(\"expected a regular input file\")\n    with path.open(\"rb\") as stream:\n        line = 0\n        while not stop.is_set():\n            raw = await asyncio.to_thread(stream.readline, MAX_LINE + 1)\n            if not raw:\n                return\n            line += 1\n            if len(raw) > MAX_LINE:\n                raise ValueError(f\"line {line} exceeds {MAX_LINE} bytes\")\n            fingerprint = hashlib.sha256(raw).hexdigest()\n            yield Record(f\"{fingerprint}:{line}\", raw)\n\n\ndef energy(samples: tuple[int, ...]) -> int:\n    \"\"\"The schema bounds the result below SQLite's signed 64-bit maximum.\"\"\"\n    return sum(value * value for value in samples)"
            }
          ]
        },
        {
          "question": "src/pulseflow/engine.py",
          "answer": [
            {
              "caption": "src/pulseflow/engine.py",
              "lang": "python",
              "code": "import asyncio\nfrom collections import Counter\nfrom collections.abc import AsyncIterable\nfrom concurrent.futures import ProcessPoolExecutor\nfrom dataclasses import dataclass\n\nfrom pydantic import ValidationError\n\nfrom .model import MAX_LINE, Event, Record, energy\nfrom .resilience import CircuitOpen, Delivery, Policy, Temporary\nfrom .storage import Store\nfrom .telemetry import emit, trace_id\n\n\n@dataclass(frozen=True, slots=True)\nclass Config:\n    workers: int = 4\n    capacity: int = 64\n    concurrency: int = 2\n\n    def __post_init__(self) -> None:\n        if not 1 <= self.concurrency <= self.workers <= 256:\n            raise ValueError(\"require 1 <= concurrency <= workers <= 256\")\n        if not 1 <= self.capacity <= 100_000:\n            raise ValueError(\"invalid queue capacity\")\n\n\nclass Pipeline:\n    \"\"\"A single-run pipeline. The caller owns any supplied CPU executor.\"\"\"\n\n    def __init__(\n        self,\n        store: Store,\n        config: Config = Config(),\n        policy: Policy = Policy(),\n        cpu: ProcessPoolExecutor | None = None,\n    ):\n        self.store = store\n        self.config = config\n        self.cpu = cpu\n        self.delivery = Delivery(config.concurrency, policy)\n        self.queue: asyncio.Queue[Record | None] = asyncio.Queue(config.capacity)\n        self.counts: Counter[str] = Counter()\n        self.peak = 0\n        self.started = False\n\n    async def process(self, record: Record) -> str:\n        try:\n            event = Event.model_validate_json(record.raw, strict=True)\n        except ValidationError:\n            return await self.store.reject(record, \"invalid\")\n        if self.cpu is None:\n            score = energy(event.samples)\n        else:\n            score = await asyncio.get_running_loop().run_in_executor(\n                self.cpu, energy, event.samples\n            )\n        try:\n            return await self.delivery.send(lambda: self.store.write(record, event, score))\n        except CircuitOpen:\n            return await self.store.reject(record, \"circuit_open\")\n        except Temporary:\n            return await self.store.reject(record, \"exhausted\")\n\n    async def worker(self) -> None:\n        while True:\n            item = await self.queue.get()\n            try:\n                if item is None:\n                    return\n                token = trace_id.set(item.key)\n                try:\n                    status = await self.process(item)\n                    self.counts[status] += 1\n                    emit(\"record.outcome\", status=status)\n                except asyncio.CancelledError:\n                    current = asyncio.current_task()\n                    if current is not None and current.cancelling() == 0:\n                        raise RuntimeError(\"dependency cancelled independently\") from None\n                    raise\n                finally:\n                    trace_id.reset(token)\n            finally:\n                self.queue.task_done()\n\n    async def run(\n        self, records: AsyncIterable[Record], stop: asyncio.Event\n    ) -> dict[str, int]:\n        if self.started:\n            raise RuntimeError(\"create a new pipeline for each run\")\n        self.started = True\n        async with asyncio.TaskGroup() as group:\n            for i in range(self.config.workers):\n                group.create_task(self.worker(), name=f\"worker-{i}\")\n            async for record in records:\n                if stop.is_set():\n                    break\n                if len(record.raw) > MAX_LINE:\n                    raise ValueError(\"oversized record\")\n                await self.queue.put(record)\n                self.counts[\"admitted\"] += 1\n                self.peak = max(self.peak, self.queue.qsize())\n            await self.queue.join()\n            for _ in range(self.config.workers):\n                await self.queue.put(None)\n        return dict(self.counts, retries=self.delivery.retries, peak_queue=self.peak)"
            }
          ]
        },
        {
          "question": "src/pulseflow/resilience.py",
          "answer": [
            {
              "caption": "src/pulseflow/resilience.py",
              "lang": "python",
              "code": "import asyncio\nimport random\nimport time\nfrom collections.abc import Awaitable, Callable\nfrom dataclasses import dataclass\nfrom math import isfinite\n\nfrom .telemetry import emit\n\n\nclass Temporary(Exception):\n    \"\"\"Only explicitly classified, safe-to-retry failures cross this boundary.\"\"\"\n\n\nclass CircuitOpen(Exception):\n    \"\"\"Fail fast until the next permitted recovery probe.\"\"\"\n\n\n@dataclass(frozen=True, slots=True)\nclass Policy:\n    attempts: int = 3\n    threshold: int = 5\n    cooldown: float = 2.0\n    base: float = 0.05\n    cap: float = 1.0\n    timeout: float = 3.0\n\n    def __post_init__(self) -> None:\n        if not 1 <= self.attempts <= 20 or self.threshold < 1:\n            raise ValueError(\"invalid attempts or failure threshold\")\n        durations = (self.cooldown, self.base, self.cap, self.timeout)\n        if any(not isfinite(x) or x <= 0 for x in durations) or self.base > self.cap:\n            raise ValueError(\"invalid timing policy\")\n\n\nclass Breaker:\n    \"\"\"Single event-loop ownership. All transitions are synchronous.\"\"\"\n\n    def __init__(self, policy: Policy, clock: Callable[[], float] = time.monotonic):\n        self.policy = policy\n        self.clock = clock\n        self.state = \"closed\"\n        self.generation = 0\n        self.failures = 0\n        self.until = 0.0\n\n    def admit(self) -> int:\n        if self.state == \"open\" and self.clock() >= self.until:\n            self.state = \"half-open\"\n            emit(\"breaker.probe\")\n        elif self.state != \"closed\":\n            raise CircuitOpen\n        return self.generation\n\n    def finish(self, ticket: int, success: bool) -> None:\n        if ticket != self.generation:\n            return  # an older call cannot undo a newer transition\n        if success:\n            self.failures = 0\n            if self.state == \"half-open\":\n                self.generation += 1\n                self.state = \"closed\"\n                emit(\"breaker.recovered\")\n            return\n        self.failures += 1\n        if self.state == \"half-open\" or self.failures >= self.policy.threshold:\n            self.generation += 1\n            self.state = \"open\"\n            self.until = self.clock() + self.policy.cooldown\n            emit(\"breaker.open\", warning=True, failures=self.failures)\n\n    def abandon(self, ticket: int) -> None:\n        if ticket == self.generation and self.state == \"half-open\":\n            self.finish(ticket, False)\n\n\nclass Delivery:\n    def __init__(\n        self,\n        concurrency: int,\n        policy: Policy,\n        *,\n        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,\n        jitter: Callable[[float, float], float] = random.uniform,\n    ):\n        if concurrency < 1:\n            raise ValueError(\"concurrency must be positive\")\n        self.slots = asyncio.BoundedSemaphore(concurrency)\n        self.policy = policy\n        self.breaker = Breaker(policy)\n        self.sleep = sleep\n        self.jitter = jitter\n        self.retries = 0\n\n    async def send(self, operation: Callable[[], Awaitable[str]]) -> str:\n        p = self.policy\n        for attempt in range(p.attempts):\n            async with self.slots:\n                ticket = self.breaker.admit()\n                try:\n                    async with asyncio.timeout(p.timeout):\n                        result = await operation()\n                except (Temporary, TimeoutError) as failure:\n                    self.breaker.finish(ticket, False)\n                    if attempt + 1 == p.attempts:\n                        raise Temporary(\"attempts exhausted\") from failure\n                except BaseException:\n                    self.breaker.abandon(ticket)\n                    raise\n                else:\n                    self.breaker.finish(ticket, True)\n                    return result\n            # No connection permit is held while backing off.\n            if self.breaker.state == \"open\":\n                raise CircuitOpen\n            delay = self.jitter(0.0, min(p.cap, p.base * 2**attempt))\n            self.retries += 1\n            emit(\"delivery.retry\", attempt=attempt + 1, delay=delay)\n            await self.sleep(delay)\n        raise AssertionError(\"empty attempt policy\")"
            }
          ]
        },
        {
          "question": "src/pulseflow/storage.py",
          "answer": [
            {
              "caption": "src/pulseflow/storage.py",
              "lang": "python",
              "code": "import asyncio\nimport sqlite3\nfrom contextlib import closing\nfrom pathlib import Path\nfrom typing import Protocol\n\nfrom .model import Event, Record\nfrom .resilience import Temporary\n\nSCHEMA = \"\"\"\nCREATE TABLE IF NOT EXISTS events (\n    event_id TEXT PRIMARY KEY, body TEXT NOT NULL, energy INTEGER NOT NULL\n);\nCREATE TABLE IF NOT EXISTS outcomes (\n    record_key TEXT PRIMARY KEY, event_id TEXT REFERENCES events(event_id),\n    reason TEXT, payload BLOB,\n    CHECK ((event_id IS NOT NULL AND reason IS NULL AND payload IS NULL)\n        OR (event_id IS NULL AND reason IS NOT NULL AND payload IS NOT NULL))\n);\nCREATE VIEW IF NOT EXISTS dlq AS\n    SELECT record_key, reason, payload FROM outcomes WHERE reason IS NOT NULL;\n\"\"\"\n\n\nclass Store(Protocol):\n    async def write(self, record: Record, event: Event, score: int) -> str: ...\n    async def reject(self, record: Record, reason: str) -> str: ...\n\n\nclass SQLiteStore:\n    \"\"\"One transaction per outcome. Each connection lives in its calling thread.\"\"\"\n\n    def __init__(self, path: Path):\n        self.path = path\n\n    def connect(self) -> sqlite3.Connection:\n        db = sqlite3.connect(self.path, timeout=1.0, isolation_level=None)\n        db.execute(\"PRAGMA foreign_keys=ON\")\n        db.execute(\"PRAGMA synchronous=FULL\")\n        return db\n\n    def initialize(self) -> None:\n        with closing(self.connect()) as db:\n            db.execute(\"PRAGMA journal_mode=WAL\")\n            db.executescript(SCHEMA)\n\n    async def write(self, record: Record, event: Event, score: int) -> str:\n        try:\n            return await asyncio.to_thread(self._commit, record, event, score, None)\n        except sqlite3.OperationalError as exc:\n            code = getattr(exc, \"sqlite_errorcode\", 0) & 255\n            if code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):\n                raise Temporary(\"database contention\") from exc\n            raise\n\n    async def reject(self, record: Record, reason: str) -> str:\n        # The DLQ bypasses the breaker. Its own failure must stop the run.\n        return await asyncio.to_thread(self._commit, record, None, 0, reason)\n\n    def _commit(self, record: Record, event: Event | None, score: int, reason: str | None) -> str:\n        with closing(self.connect()) as db, db:\n            db.execute(\"BEGIN IMMEDIATE\")\n            previous = db.execute(\n                \"SELECT event_id FROM outcomes WHERE record_key=?\", (record.key,)\n            ).fetchone()\n            if previous is not None and previous[0] is not None:\n                return \"duplicate\"\n            if event is not None:\n                body = event.model_dump_json()\n                found = db.execute(\n                    \"SELECT body FROM events WHERE event_id=?\", (event.event_id,)\n                ).fetchone()\n                if found is None:\n                    db.execute(\"INSERT INTO events VALUES (?, ?, ?)\", (event.event_id, body, score))\n                if found is None or found[0] == body:\n                    db.execute(\n                        \"\"\"INSERT INTO outcomes VALUES (?, ?, NULL, NULL)\n                           ON CONFLICT(record_key) DO UPDATE SET\n                           event_id=excluded.event_id, reason=NULL, payload=NULL\"\"\",\n                        (record.key, event.event_id),\n                    )\n                    return \"stored\" if found is None else \"duplicate\"\n                reason = \"conflicting_id\"\n            if reason is None:\n                raise ValueError(\"missing rejection reason\")\n            db.execute(\n                \"\"\"INSERT INTO outcomes VALUES (?, NULL, ?, ?)\n                   ON CONFLICT(record_key) DO UPDATE SET reason=excluded.reason,\n                   payload=excluded.payload\"\"\",\n                (record.key, reason, record.raw),\n            )\n            return reason"
            }
          ]
        },
        {
          "question": "src/pulseflow/telemetry.py",
          "answer": [
            {
              "caption": "src/pulseflow/telemetry.py",
              "lang": "python",
              "code": "import json\nimport logging\nfrom contextvars import ContextVar\nfrom datetime import UTC, datetime\n\ntrace_id = ContextVar[str](\"trace_id\", default=\"-\")\nlogger = logging.getLogger(\"pulseflow\")\n\n\ndef configure(verbose: bool) -> None:\n    handler = logging.StreamHandler()\n    handler.setFormatter(logging.Formatter(\"%(message)s\"))\n    logger.handlers[:] = [handler]\n    logger.propagate = False\n    logger.setLevel(logging.INFO if verbose else logging.WARNING)\n\n\ndef emit(event: str, *, warning: bool = False, **fields: str | float) -> None:\n    level = logging.WARNING if warning else logging.INFO\n    if logger.isEnabledFor(level):\n        row = {\n            \"time\": datetime.now(UTC).isoformat(),\n            \"level\": logging.getLevelName(level),\n            \"trace_id\": trace_id.get(),\n            \"event\": event,\n            **fields,\n        }\n        logger.log(level, json.dumps(row, separators=(\",\", \":\"), allow_nan=False))"
            }
          ]
        },
        {
          "question": "src/pulseflow/cli.py",
          "answer": [
            {
              "caption": "src/pulseflow/cli.py",
              "lang": "python",
              "code": "import argparse\nimport asyncio\nimport json\nimport math\nimport signal\nimport sqlite3\nfrom collections.abc import Iterator\nfrom concurrent.futures import ProcessPoolExecutor\nfrom contextlib import contextmanager, nullcontext\nfrom multiprocessing import get_context\nfrom pathlib import Path\nfrom types import FrameType\n\nfrom .engine import Config, Pipeline\nfrom .model import read_jsonl\nfrom .storage import SQLiteStore\nfrom .telemetry import configure, emit\n\n\n@contextmanager\ndef signals(stop: asyncio.Event) -> Iterator[None]:\n    loop = asyncio.get_running_loop()\n\n    def request_stop(signum: int, frame: FrameType | None) -> None:\n        loop.call_soon_threadsafe(stop.set)\n\n    previous = {sig: signal.getsignal(sig) for sig in (signal.SIGINT, signal.SIGTERM)}\n    try:\n        for sig in previous:\n            signal.signal(sig, request_stop)\n        yield\n    finally:\n        for sig, handler in previous.items():\n            signal.signal(sig, handler if handler is not None else signal.SIG_DFL)\n\n\nasync def supervise(\n    pipeline: Pipeline, source: Path, stop: asyncio.Event, grace: float\n) -> dict[str, int]:\n    job = asyncio.create_task(pipeline.run(read_jsonl(source, stop), stop))\n    requested = asyncio.create_task(stop.wait())\n    try:\n        done, _ = await asyncio.wait({job, requested}, return_when=asyncio.FIRST_COMPLETED)\n        if requested in done:\n            emit(\"shutdown.drain\", warning=True, seconds=grace)\n            async with asyncio.timeout(grace):\n                return await job\n        return await job\n    finally:\n        for task in (requested, job):\n            if not task.done():\n                task.cancel()\n        await asyncio.gather(requested, job, return_exceptions=True)\n\n\nasync def execute(args: argparse.Namespace, cpu: ProcessPoolExecutor | None) -> int:\n    stop = asyncio.Event()\n    config = Config(args.workers, args.capacity, args.concurrency)\n    store = SQLiteStore(args.db)\n    pipeline = Pipeline(store, config, cpu=cpu)\n    with signals(stop):\n        await asyncio.to_thread(store.initialize)\n        emit(\"pipeline.ready\")\n        stats = await supervise(pipeline, args.source, stop, args.grace)\n    print(json.dumps({**stats, \"stopped\": stop.is_set()}, sort_keys=True))\n    if stop.is_set():\n        return 130\n    if any(stats.get(k, 0) for k in (\"invalid\", \"conflicting_id\", \"exhausted\", \"circuit_open\")):\n        return 2\n    return 0\n\n\ndef main() -> int:\n    parser = argparse.ArgumentParser(description=\"Ingest an immutable JSONL file\")\n    parser.add_argument(\"source\", type=Path)\n    parser.add_argument(\"--db\", type=Path, default=Path(\"pulseflow.sqlite3\"))\n    parser.add_argument(\"--workers\", type=int, default=4)\n    parser.add_argument(\"--capacity\", type=int, default=64)\n    parser.add_argument(\"--concurrency\", type=int, default=2)\n    parser.add_argument(\"--processes\", type=int, default=0)\n    parser.add_argument(\"--grace\", type=float, default=15.0)\n    parser.add_argument(\"--verbose\", action=\"store_true\")\n    args = parser.parse_args()\n    if not math.isfinite(args.grace) or args.grace <= 0 or not 0 <= args.processes <= 32:\n        parser.error(\"invalid grace period or process count\")\n    if not args.source.is_file() or args.source.resolve() == args.db.resolve():\n        parser.error(\"provide a regular source file separate from the database\")\n    configure(args.verbose)\n    with (\n        ProcessPoolExecutor(args.processes, mp_context=get_context(\"spawn\"))\n        if args.processes\n        else nullcontext()\n    ) as cpu:\n        try:\n            return asyncio.run(execute(args, cpu))\n        except (ExceptionGroup, OSError, sqlite3.Error, ValueError) as exc:\n            emit(\"pipeline.failed\", warning=True, kind=type(exc).__name__)\n            return 1\n\n\nif __name__ == \"__main__\":\n    raise SystemExit(main())"
            }
          ]
        },
        {
          "question": "src/pulseflow/bench.py",
          "answer": [
            {
              "caption": "src/pulseflow/bench.py",
              "lang": "python",
              "code": "import argparse\nimport asyncio\nimport json\nimport statistics\nimport tempfile\nimport time\nimport tracemalloc\nfrom collections import deque\nfrom collections.abc import AsyncIterator\nfrom pathlib import Path\n\nfrom .engine import Config, Pipeline\nfrom .model import Record\nfrom .storage import SQLiteStore\n\n\nasync def source(n: int, width: int) -> AsyncIterator[Record]:\n    values = \",\".join([\"12\"] * width)\n    for index in range(n):\n        body = f'{{\"event_id\":\"b{index}\",\"samples\":[{values}]}}'\n        yield Record(f\"bench:{index}\", body.encode())\n\n\nasync def watch(lags: deque[float], done: asyncio.Event) -> None:\n    loop = asyncio.get_running_loop()\n    due = loop.time() + 0.01\n    while not done.is_set():\n        await asyncio.sleep(max(0.0, due - loop.time()))\n        now = loop.time()\n        lags.append(max(0.0, now - due) * 1000)\n        due = max(due + 0.01, now)\n\n\nasync def trial(path: Path, args: argparse.Namespace) -> None:\n    store = SQLiteStore(path)\n    store.initialize()\n    pipeline = Pipeline(store, Config(args.workers, args.capacity, args.concurrency))\n    done = asyncio.Event()\n    lags: deque[float] = deque(maxlen=10_000)\n    sampler = asyncio.create_task(watch(lags, done))\n    await asyncio.sleep(0)\n    if args.trace:\n        tracemalloc.start(5)\n    try:\n        start = time.perf_counter()\n        stats = await pipeline.run(source(args.count, args.width), asyncio.Event())\n        elapsed = time.perf_counter() - start\n        peak = tracemalloc.get_traced_memory()[1] if args.trace else None\n    finally:\n        if args.trace:\n            tracemalloc.stop()\n        done.set()\n        await sampler\n    if stats.get(\"stored\") != args.count:\n        raise RuntimeError(f\"incomplete benchmark: {stats}\")\n    p95 = statistics.quantiles(lags, n=100, method=\"inclusive\")[94] if len(lags) >= 20 else None\n    print(json.dumps({\n        **stats, \"seconds\": elapsed, \"rows_per_s\": args.count / elapsed,\n        \"peak_traced_bytes\": peak, \"lag_samples\": len(lags),\n        \"lag_p95_ms\": p95, \"lag_max_ms\": max(lags, default=0.0),\n    }, sort_keys=True))\n\n\ndef main() -> None:\n    parser = argparse.ArgumentParser(description=\"Profile synthetic events in a fresh SQLite file\")\n    parser.add_argument(\"--count\", type=int, default=1000)\n    parser.add_argument(\"--width\", type=int, default=32)\n    parser.add_argument(\"--workers\", type=int, default=4)\n    parser.add_argument(\"--concurrency\", type=int, default=2)\n    parser.add_argument(\"--capacity\", type=int, default=64)\n    parser.add_argument(\"--trace\", action=\"store_true\")\n    args = parser.parse_args()\n    if args.count < 1 or not 1 <= args.width <= 4096:\n        parser.error(\"expected count > 0 and 1 <= width <= 4096\")\n    with tempfile.TemporaryDirectory() as directory:\n        asyncio.run(trial(Path(directory) / \"bench.sqlite3\", args))\n\n\nif __name__ == \"__main__\":\n    main()"
            }
          ]
        },
        {
          "heading": "Inject failures before load testing"
        },
        "The tests deliberately lose a response after a real commit, force a blocked producer, cancel a recovery probe, remove the DLQ table and send actual POSIX signals to a running child. Failing tests should identify whether the defect is in accounting, scheduling, persistence or shutdown.",
        {
          "caption": "From pulseflow · development environment",
          "lang": "bash",
          "code": "uv run --locked pytest -q\nuv run --locked ruff check src tests\nuv run --locked mypy src\nuv build"
        },
        {
          "question": "tests/test_pipeline.py",
          "answer": [
            {
              "caption": "tests/test_pipeline.py",
              "lang": "python",
              "code": "import asyncio\nimport sqlite3\nimport tempfile\nimport unittest\nfrom collections.abc import AsyncIterator\nfrom contextlib import closing\nfrom pathlib import Path\n\nfrom pulseflow.engine import Config, Pipeline\nfrom pulseflow.model import MAX_LINE, Event, Record, read_jsonl\nfrom pulseflow.resilience import Breaker, CircuitOpen, Delivery, Policy, Temporary\nfrom pulseflow.storage import SQLiteStore\nfrom pulseflow.telemetry import trace_id\n\nGOOD = b'{\"event_id\":\"station\",\"samples\":[-3,4]}'\nFAST = Policy(attempts=2, base=0.001, cap=0.002, threshold=5)\n\n\nasync def stream(*items: bytes) -> AsyncIterator[Record]:\n    for index, raw in enumerate(items):\n        yield Record(f\"r-{index}\", raw)\n\n\nclass FaultStore(SQLiteStore):\n    \"\"\"Inject failures at opposite sides of a real SQLite commit.\"\"\"\n\n    mode = \"ready\"\n    calls = 0\n\n    async def write(self, record: Record, event: Event, score: int) -> str:\n        self.calls += 1\n        if self.mode == \"offline\":\n            raise Temporary\n        if self.mode == \"fatal\":\n            raise OSError(\"disk unavailable\")\n        status = await super().write(record, event, score)\n        if self.mode == \"ack_lost\":\n            raise TimeoutError\n        return status\n\n\nclass PipelineTests(unittest.IsolatedAsyncioTestCase):\n    def setUp(self) -> None:\n        directory = tempfile.TemporaryDirectory()\n        self.addCleanup(directory.cleanup)\n        self.root = Path(directory.name)\n        self.store = FaultStore(self.root / \"test.db\")\n        self.store.initialize()\n\n    def rows(self, query: str) -> list[tuple[object, ...]]:\n        with closing(sqlite3.connect(self.store.path)) as db:\n            return db.execute(query).fetchall()\n\n    async def ingest(self, *items: bytes) -> dict[str, int]:\n        pipeline = Pipeline(self.store, Config(2, 1, 1), FAST)\n        async with asyncio.timeout(5):\n            return await pipeline.run(stream(*items), asyncio.Event())\n\n    async def test_schema_and_duplicate(self) -> None:\n        result = await self.ingest(GOOD, GOOD, b'{\"event_id\":\"x\",\"samples\":[\"2\"]}', b\"x\")\n        self.assertEqual(result[\"invalid\"], 2)\n        self.assertEqual(result[\"duplicate\"], 1)\n        self.assertEqual(self.rows(\"SELECT energy FROM events\"), [(25,)])\n        self.assertEqual(self.rows(\"SELECT count(*) FROM dlq\"), [(2,)])\n        self.assertEqual(self.store.calls, 2)\n\n    async def test_conflict_never_overwrites(self) -> None:\n        await self.ingest(GOOD)\n        result = await self.ingest(GOOD, GOOD.replace(b\"4\", b\"7\"))\n        self.assertEqual(result[\"conflicting_id\"], 1)\n        self.assertEqual(self.rows(\"SELECT energy FROM events\"), [(25,)])\n\n    async def test_post_commit_timeout_cannot_demote_success(self) -> None:\n        self.store.mode = \"ack_lost\"\n        result = await self.ingest(GOOD)\n        self.assertEqual(result[\"retries\"], 1)\n        self.assertEqual(result[\"duplicate\"], 1)\n        self.assertEqual(self.rows(\"SELECT count(*) FROM events\"), [(1,)])\n        self.assertEqual(self.rows(\"SELECT count(*) FROM dlq\"), [(0,)])\n\n    async def test_replay_clears_transient_dlq(self) -> None:\n        self.store.mode = \"offline\"\n        result = await self.ingest(GOOD)\n        self.assertEqual(result[\"exhausted\"], 1)\n        self.assertEqual(self.rows(\"SELECT reason FROM dlq\"), [(\"exhausted\",)])\n        self.store.mode = \"ready\"\n        await self.ingest(GOOD)\n        self.assertEqual(self.rows(\"SELECT count(*) FROM dlq\"), [(0,)])\n\n    async def test_fatal_worker_interrupts_full_queue(self) -> None:\n        self.store.mode = \"fatal\"\n        with self.assertRaises(ExceptionGroup) as caught:\n            await self.ingest(*([GOOD] * 40))\n        self.assertIsNotNone(caught.exception.subgroup(OSError))\n        self.assertEqual(self.rows(\"SELECT count(*) FROM outcomes\"), [(0,)])\n\n    async def test_dlq_failure_is_fatal(self) -> None:\n        with closing(self.store.connect()) as db:\n            db.execute(\"DROP TABLE outcomes\")\n        with self.assertRaises(ExceptionGroup) as caught:\n            await self.ingest(b\"broken\")\n        self.assertIsNotNone(caught.exception.subgroup(sqlite3.OperationalError))\n\n    async def test_oversize_input_is_not_split(self) -> None:\n        path = self.root / \"oversized\"\n        path.write_bytes(b\"x\" * (MAX_LINE + 1))\n        with self.assertRaises(ValueError):\n            await anext(read_jsonl(path, asyncio.Event()))\n\n    async def test_backpressure_and_stop(self) -> None:\n        entered, release, stop = asyncio.Event(), asyncio.Event(), asyncio.Event()\n        seen: list[str] = []\n        produced: list[int] = []\n\n        class Slow(FaultStore):\n            async def write(self, record: Record, event: Event, score: int) -> str:\n                seen.append(trace_id.get())\n                entered.set()\n                await release.wait()\n                return await super().write(record, event, score)\n\n        async def many() -> AsyncIterator[Record]:\n            for i in range(100):\n                produced.append(i)\n                yield Record(str(i), GOOD)\n\n        pipe = Pipeline(Slow(self.store.path), Config(1, 1, 1))\n        async with asyncio.timeout(5):\n            task = asyncio.create_task(pipe.run(many(), stop))\n            await entered.wait()\n            while len(produced) < 3:\n                await asyncio.sleep(0)\n            self.assertEqual(len(produced), 3)  # worker + queue + blocked producer\n            stop.set()\n            release.set()\n            stats = await task\n        self.assertEqual(stats[\"admitted\"], 3)\n        self.assertEqual(stats[\"peak_queue\"], 1)\n        self.assertEqual(seen, [\"0\", \"1\", \"2\"])\n        self.assertEqual(trace_id.get(), \"-\")\n\n    async def test_breaker_routes_without_more_calls(self) -> None:\n        self.store.mode = \"offline\"\n        pipe = Pipeline(self.store, Config(1, 2, 1), Policy(threshold=1, cooldown=60))\n        stats = await pipe.run(stream(GOOD, GOOD), asyncio.Event())\n        self.assertEqual(stats[\"circuit_open\"], 2)\n        self.assertEqual(self.store.calls, 1)\n\n    async def test_cancelled_probe_reopens(self) -> None:\n        now = [0.0]\n        delivery = Delivery(1, Policy(threshold=1, cooldown=1))\n        delivery.breaker = Breaker(delivery.policy, lambda: now[0])\n        breaker = delivery.breaker\n        breaker.finish(breaker.admit(), False)\n        now[0] = 2.0\n        entered = asyncio.Event()\n\n        async def hang() -> str:\n            entered.set()\n            await asyncio.Event().wait()\n            raise AssertionError\n\n        async with asyncio.timeout(3):\n            job = asyncio.create_task(delivery.send(hang))\n            await entered.wait()\n            job.cancel()\n            with self.assertRaises(asyncio.CancelledError):\n                await job\n        self.assertEqual(breaker.state, \"open\")\n\n    async def test_single_probe_and_late_success(self) -> None:\n        now = [0.0]\n        breaker = Breaker(Policy(threshold=1, cooldown=1), lambda: now[0])\n        older, failure = breaker.admit(), breaker.admit()\n        breaker.finish(failure, False)\n        breaker.finish(older, True)\n        with self.assertRaises(CircuitOpen):\n            breaker.admit()\n        now[0] = 1.0\n        ticket = breaker.admit()\n        with self.assertRaises(CircuitOpen):\n            breaker.admit()\n        breaker.finish(ticket, True)\n        self.assertEqual(breaker.state, \"closed\")\n\n    async def test_backoff_outside_permit(self) -> None:\n        delays: list[float] = []\n\n        async def pause(delay: float) -> None:\n            self.assertFalse(sender.slots.locked())\n            delays.append(delay)\n\n        async def unavailable() -> str:\n            raise Temporary\n\n        sender = Delivery(1, Policy(attempts=4, base=0.1, cap=0.15),\n                          sleep=pause, jitter=lambda low, high: high)\n        with self.assertRaises(Temporary):\n            await sender.send(unavailable)\n        self.assertEqual(delays, [0.1, 0.15, 0.15])"
            }
          ]
        },
        {
          "question": "tests/test_policy.py",
          "answer": [
            {
              "caption": "tests/test_policy.py",
              "lang": "python",
              "code": "import asyncio\nimport unittest\n\nfrom pulseflow.resilience import Delivery, Policy, Temporary\n\n\nclass Limits(unittest.IsolatedAsyncioTestCase):\n    async def test_timeout(self) -> None:\n        middleware = Delivery(1, Policy(attempts=1, timeout=0.02))\n\n        async def blocked() -> str:\n            await asyncio.Event().wait()\n            raise AssertionError\n\n        with self.assertRaises(Temporary):\n            await middleware.send(blocked)\n        self.assertFalse(middleware.slots.locked())\n\n    async def test_concurrency(self) -> None:\n        middleware = Delivery(2, Policy())\n        entered, release = asyncio.Event(), asyncio.Event()\n        active = peak = 0\n\n        async def probe() -> str:\n            nonlocal active, peak\n            active += 1\n            peak = max(active, peak)\n            if active == 2:\n                entered.set()\n            try:\n                await release.wait()\n                return \"stored\"\n            finally:\n                active -= 1\n\n        async with asyncio.timeout(3), asyncio.TaskGroup() as group:\n            tasks = [group.create_task(middleware.send(probe)) for _ in range(20)]\n            await entered.wait()\n            release.set()\n        self.assertEqual(peak, 2)\n        self.assertEqual(active, 0)\n        self.assertTrue(all(task.result() == \"stored\" for task in tasks))\n\n    async def test_invalid_policy(self) -> None:\n        for duration in (0.0, float(\"inf\"), float(\"nan\")):\n            with self.assertRaises(ValueError):\n                Policy(timeout=duration)"
            }
          ]
        },
        {
          "question": "tests/test_async.py",
          "answer": [
            {
              "caption": "tests/test_async.py",
              "lang": "python",
              "code": "import asyncio\nfrom pathlib import Path\n\nimport pytest\n\nfrom pulseflow.engine import Config, Pipeline\nfrom pulseflow.model import read_jsonl\nfrom pulseflow.resilience import Delivery, Policy, Temporary\nfrom pulseflow.storage import SQLiteStore\n\n\n@pytest.mark.asyncio\n@pytest.mark.parametrize(\"capacity\", [1, 4, 32])\nasync def test_file_replay(tmp_path: Path, capacity: int) -> None:\n    source = tmp_path / \"events.jsonl\"\n    source.write_bytes(b'{\"event_id\":\"p\",\"samples\":[5]}\\n' * 10)\n    store = SQLiteStore(tmp_path / \"events.db\")\n    store.initialize()\n    for expected in (1, 0):\n        pipeline = Pipeline(store, Config(3, capacity, 2))\n        stop = asyncio.Event()\n        async with asyncio.timeout(5):\n            result = await pipeline.run(read_jsonl(source, stop), stop)\n        assert result.get(\"stored\", 0) == expected\n        assert result[\"duplicate\"] == 10 - expected\n        assert result[\"peak_queue\"] <= capacity\n\n\n@pytest.mark.asyncio\nasync def test_real_deadline_releases_permit() -> None:\n    sender = Delivery(1, Policy(attempts=1, timeout=0.02))\n\n    async def stalled() -> str:\n        await asyncio.Event().wait()\n        raise AssertionError\n\n    with pytest.raises(Temporary):\n        await sender.send(stalled)\n    assert not sender.slots.locked()"
            }
          ]
        },
        {
          "question": "tests/test_signals.py",
          "answer": [
            {
              "caption": "tests/test_signals.py",
              "lang": "python",
              "code": "import asyncio\nimport json\nimport os\nimport signal\nimport sqlite3\nimport sys\nimport tempfile\nimport unittest\nfrom contextlib import closing\nfrom pathlib import Path\n\n\n@unittest.skipUnless(os.name == \"posix\", \"requires POSIX signal delivery\")\nclass ShutdownTests(unittest.IsolatedAsyncioTestCase):\n    async def exercise(self, sig: signal.Signals) -> None:\n        with tempfile.TemporaryDirectory() as directory:\n            source = Path(directory) / \"input.jsonl\"\n            database = Path(directory) / \"test.db\"\n            source.write_bytes(b'{\"event_id\":\"sensor\",\"samples\":[3,4]}\\n' * 20000)\n            process = await asyncio.create_subprocess_exec(\n                sys.executable, \"-m\", \"pulseflow.cli\", str(source), \"--db\", str(database),\n                \"--capacity\", \"4\", \"--verbose\", stdout=asyncio.subprocess.PIPE,\n                stderr=asyncio.subprocess.PIPE,\n            )\n            try:\n                async with asyncio.timeout(15):\n                    assert process.stderr is not None\n                    while True:\n                        line = await process.stderr.readline()\n                        if not line:\n                            self.fail(\"no committed record before process exit\")\n                        if json.loads(line)[\"event\"] == \"record.outcome\":\n                            break\n                    process.send_signal(sig)\n                    output, _ = await process.communicate()\n                self.assertEqual(process.returncode, 130)\n                summary = json.loads(output)\n                self.assertTrue(summary[\"stopped\"])\n                self.assertLess(summary[\"admitted\"], 20000)\n                with closing(sqlite3.connect(database)) as db:\n                    count = db.execute(\"SELECT count(*) FROM outcomes\").fetchone()[0]\n                    self.assertGreater(count, 0)\n                    self.assertEqual(count, summary[\"admitted\"])\n            finally:\n                if process.returncode is None:\n                    process.kill()\n                    await process.wait()\n\n    async def test_sigterm(self) -> None:\n        await self.exercise(signal.SIGTERM)\n\n    async def test_sigint(self) -> None:\n        await self.exercise(signal.SIGINT)"
            }
          ]
        },
        {
          "note": "Verification scope: 17 unittest cases passed with CPython 3.12.16 and Pydantic 2.13.4, including SIGINT and SIGTERM on Linux. The three dependency-free policy tests also passed on CPython 3.13.5. All Python sources compiled on 3.13.5. The complete 3.13 dependency environment, pytest, Ruff and mypy were unavailable. The commands above are the intended release checks."
        }
      ],
      [
        {
          "heading": "Benchmark the same workload twice"
        },
        {
          "caption": "Isolate profiling overhead before tuning",
          "lang": "bash",
          "code": "uv run --locked pulseflow-bench --count 500 --width 32\nuv run --locked pulseflow-bench --count 500 --width 32 --trace\nuv run --locked pulseflow-bench --count 5000 --width 128 --workers 8 --capacity 32 --concurrency 2"
        },
        "The benchmark generates events in memory and uses a fresh local SQLite file. It times generation through completed commits. It excludes schema initialization, source-file reads and line fingerprints. A 10 ms loop probe records lateness using the loop’s monotonic clock. The most recent 10,000 samples are retained. Below 20 samples the p95 is omitted.",
        {
          "table": [
            [
              "One Linux run · 500 events, 32 samples each",
              "Untraced",
              "With tracemalloc"
            ],
            [
              "Committed events",
              "500",
              "500"
            ],
            [
              "Elapsed",
              "0.241 s",
              "0.739 s"
            ],
            [
              "Throughput",
              "2,071 events/s",
              "676 events/s"
            ],
            [
              "Loop lag p95",
              "0.49 ms",
              "3.91 ms"
            ],
            [
              "Lag observations",
              "25",
              "74"
            ],
            [
              "Peak traced memory",
              "Not measured",
              "529,155 bytes"
            ],
            [
              "Peak queue occupancy",
              "64",
              "64"
            ]
          ]
        },
        "These observations on Python 3.12.16 are a short diagnostic, not a service capacity claim. Tracing changed throughput substantially. A full queue appeared in both runs. To understand why, instrument time waiting on put, permit acquisition and transaction completion separately. Repeat with real files and the actual storage device. Compare several fresh processes and report tails and error counts as well as medians.",
        {
          "heading": "Move CPU work only after measuring"
        },
        {
          "caption": "Compare serial and spawned transforms on identical input with fresh databases",
          "lang": "bash",
          "code": "uv run --locked pulseflow examples/events.jsonl --db baseline.sqlite3\nuv run --locked pulseflow examples/events.jsonl --db process.sqlite3 --processes 2"
        },
        "The tiny fixture is a correctness check. For performance, generate a representative file with unique IDs and vary the input width. The energy kernel is small. Spawn startup, pickling and IPC can dominate it. A process pool should earn its complexity through better useful throughput or lower loop lag after accounting for startup, memory and CPU limits.",
        "A free-threaded build is an alternative experiment. Verify extension compatibility and the runtime GIL state after imports. Compare the same pure transform in a bounded ThreadPoolExecutor, keeping storage and breaker ownership on the original event loop. Do not disable the GIL forcibly to make an incompatible dependency appear to scale.",
        {
          "heading": "Operational limits"
        },
        "SQLite WAL allows readers and a writer to coexist, but writes still serialize. Increasing concurrency can increase lock pressure. The DLQ bypasses the delivery breaker but uses the same disk. Keep an independent source of truth and reserve storage. For stronger isolation, put quarantine on a separately provisioned durable service and define reconciliation across stores.",
        "Quarantined bytes can contain confidential data. Restrict access to the database, WAL files and backups. Apply retention and audit policies. The trace fingerprint can link related data, so do not treat it as anonymization. Production deployments should also budget synchronous log output and move slow exporters behind bounded queues.",
        "Tasks can finish out of order. For conflicting bodies under one event ID the first commit wins, which can differ from input order. For strict ordering, partition by stable keys with one ordered owner per partition, or use sequence-aware conditional writes. Never silently equate a larger queue with higher sustainable throughput."
      ],
      [
        {
          "question": "The sink committed successfully, the response was lost, and the retry exhausted its budget. What must survive a replay?",
          "answer": [
            "The committed event must remain unique. A rejection must never downgrade a previously confirmed line. Check the event and outcome in the same durable transaction. Replay an identical body and verify the same energy and no extra canonical event. For a remote service, reconcile by operation ID before claiming failure."
          ]
        },
        {
          "question": "A deployment receives SIGTERM with a full queue and an unavailable database. What can the service honestly promise?",
          "answer": [
            "Stop admission, attempt the drain and report failure if neither path can commit. Do not declare success on task_done or assume cancellation stops a native write. Preserve the immutable input for supervised replay. Track successful outcomes separately from admissions and inspect final state after recovery."
          ]
        }
      ]
    ]
  }
], [
  [
    "Ingestion",
    "JSONL",
    "Read one bounded physical line. A record key combines its exact bytes’ fingerprint with its line number. Oversize input aborts ingestion instead of producing a misleading partial row.",
    "async def read_jsonl(path: Path, stop: asyncio.Event) -> AsyncIterator[Record]:\n    \"\"\"Require a regular immutable input file. Include newline in the byte limit.\"\"\"\n    if not path.is_file():\n        raise ValueError(\"expected a regular input file\")\n    with path.open(\"rb\") as stream:\n        line = 0\n        while not stop.is_set():\n            raw = await asyncio.to_thread(stream.readline, MAX_LINE + 1)\n            if not raw:\n                return\n            line += 1\n            if len(raw) > MAX_LINE:\n                raise ValueError(f\"line {line} exceeds {MAX_LINE} bytes\")\n            fingerprint = hashlib.sha256(raw).hexdigest()\n            yield Record(f\"{fingerprint}:{line}\", raw)",
    "model.py"
  ],
  [
    "Queue",
    "bounded",
    "When the queue is full, the producer waits. During shutdown a blocked admission can finish. The reader then stops and the queue drains.",
    "async def run(\n    self, records: AsyncIterable[Record], stop: asyncio.Event\n) -> dict[str, int]:\n    if self.started:\n        raise RuntimeError(\"create a new pipeline for each run\")\n    self.started = True\n    async with asyncio.TaskGroup() as group:\n        for i in range(self.config.workers):\n            group.create_task(self.worker(), name=f\"worker-{i}\")\n        async for record in records:\n            if stop.is_set():\n                break\n            if len(record.raw) > MAX_LINE:\n                raise ValueError(\"oversized record\")\n            await self.queue.put(record)\n            self.counts[\"admitted\"] += 1\n            self.peak = max(self.peak, self.queue.qsize())\n        await self.queue.join()\n        for _ in range(self.config.workers):\n            await self.queue.put(None)\n    return dict(self.counts, retries=self.delivery.retries, peak_queue=self.peak)",
    "engine.py"
  ],
  [
    "Worker pool",
    "TaskGroup",
    "A worker handles one record and resets the trace binding in finally. A fatal error cancels sibling tasks. The separate semaphore controls concurrent sink attempts.",
    "async def worker(self) -> None:\n    while True:\n        item = await self.queue.get()\n        try:\n            if item is None:\n                return\n            token = trace_id.set(item.key)\n            try:\n                status = await self.process(item)\n                self.counts[status] += 1\n                emit(\"record.outcome\", status=status)\n            except asyncio.CancelledError:\n                current = asyncio.current_task()\n                if current is not None and current.cancelling() == 0:\n                    raise RuntimeError(\"dependency cancelled independently\") from None\n                raise\n            finally:\n                trace_id.reset(token)\n        finally:\n            self.queue.task_done()",
    "engine.py"
  ],
  [
    "Validation",
    "Pydantic v2",
    "Strict JSON validation rejects malformed records before computing energy. Invalid input goes directly to quarantine. A failed quarantine write escapes the worker.",
    "async def process(self, record: Record) -> str:\n    try:\n        event = Event.model_validate_json(record.raw, strict=True)\n    except ValidationError:\n        return await self.store.reject(record, \"invalid\")\n    if self.cpu is None:\n        score = energy(event.samples)\n    else:\n        score = await asyncio.get_running_loop().run_in_executor(\n            self.cpu, energy, event.samples\n        )\n    try:\n        return await self.delivery.send(lambda: self.store.write(record, event, score))\n    except CircuitOpen:\n        return await self.store.reject(record, \"circuit_open\")\n    except Temporary:\n        return await self.store.reject(record, \"exhausted\")",
    "engine.py"
  ],
  [
    "Retry",
    "full jitter",
    "Only Temporary and TimeoutError consume the retry budget. Sleep occurs outside the semaphore. A breaker that opens earlier stops the retry sequence.",
    "async def send(self, operation: Callable[[], Awaitable[str]]) -> str:\n    p = self.policy\n    for attempt in range(p.attempts):\n        async with self.slots:\n            ticket = self.breaker.admit()\n            try:\n                async with asyncio.timeout(p.timeout):\n                    result = await operation()\n            except (Temporary, TimeoutError) as failure:\n                self.breaker.finish(ticket, False)\n                if attempt + 1 == p.attempts:\n                    raise Temporary(\"attempts exhausted\") from failure\n            except BaseException:\n                self.breaker.abandon(ticket)\n                raise\n            else:\n                self.breaker.finish(ticket, True)\n                return result\n        # No connection permit is held while backing off.\n        if self.breaker.state == \"open\":\n            raise CircuitOpen\n        delay = self.jitter(0.0, min(p.cap, p.base * 2**attempt))\n        self.retries += 1\n        emit(\"delivery.retry\", attempt=attempt + 1, delay=delay)\n        await self.sleep(delay)\n    raise AssertionError(\"empty attempt policy\")",
    "resilience.py"
  ],
  [
    "Circuit breaker",
    "one probe",
    "Once cooldown expires, exactly one caller gets the probe ticket. Stale completions from before the trip cannot close a newer circuit. Cancelling the probe reopens it.",
    "def admit(self) -> int:\n    if self.state == \"open\" and self.clock() >= self.until:\n        self.state = \"half-open\"\n        emit(\"breaker.probe\")\n    elif self.state != \"closed\":\n        raise CircuitOpen\n    return self.generation\n\ndef finish(self, ticket: int, success: bool) -> None:\n    if ticket != self.generation:\n        return  # an older call cannot undo a newer transition\n    if success:\n        self.failures = 0\n        if self.state == \"half-open\":\n            self.generation += 1\n            self.state = \"closed\"\n            emit(\"breaker.recovered\")\n        return\n    self.failures += 1\n    if self.state == \"half-open\" or self.failures >= self.policy.threshold:\n        self.generation += 1\n        self.state = \"open\"\n        self.until = self.clock() + self.policy.cooldown\n        emit(\"breaker.open\", warning=True, failures=self.failures)\n\ndef abandon(self, ticket: int) -> None:\n    if ticket == self.generation and self.state == \"half-open\":\n        self.finish(ticket, False)",
    "resilience.py"
  ],
  [
    "Dead letters",
    "SQLite view",
    "Rejection bypasses the delivery circuit. The outcomes table stores a reason and original bytes. A later successful replay removes the row from the DLQ view. Storage failures stop processing.",
    "async def reject(self, record: Record, reason: str) -> str:\n    # The DLQ bypasses the breaker. Its own failure must stop the run.\n    return await asyncio.to_thread(self._commit, record, None, 0, reason)",
    "storage.py"
  ],
  [
    "Storage",
    "SQLite WAL",
    "A transaction protects both event identity and the record outcome. The first committed body wins. An identical body is a duplicate. A different body under the same ID is quarantined.",
    "def _commit(self, record: Record, event: Event | None, score: int, reason: str | None) -> str:\n    with closing(self.connect()) as db, db:\n        db.execute(\"BEGIN IMMEDIATE\")\n        previous = db.execute(\n            \"SELECT event_id FROM outcomes WHERE record_key=?\", (record.key,)\n        ).fetchone()\n        if previous is not None and previous[0] is not None:\n            return \"duplicate\"\n        if event is not None:\n            body = event.model_dump_json()\n            found = db.execute(\n                \"SELECT body FROM events WHERE event_id=?\", (event.event_id,)\n            ).fetchone()\n            if found is None:\n                db.execute(\"INSERT INTO events VALUES (?, ?, ?)\", (event.event_id, body, score))\n            if found is None or found[0] == body:\n                db.execute(\n                    \"\"\"INSERT INTO outcomes VALUES (?, ?, NULL, NULL)\n                       ON CONFLICT(record_key) DO UPDATE SET\n                       event_id=excluded.event_id, reason=NULL, payload=NULL\"\"\",\n                    (record.key, event.event_id),\n                )\n                return \"stored\" if found is None else \"duplicate\"\n            reason = \"conflicting_id\"\n        if reason is None:\n            raise ValueError(\"missing rejection reason\")\n        db.execute(\n            \"\"\"INSERT INTO outcomes VALUES (?, NULL, ?, ?)\n               ON CONFLICT(record_key) DO UPDATE SET reason=excluded.reason,\n               payload=excluded.payload\"\"\",\n            (record.key, reason, record.raw),\n        )\n        return reason",
    "storage.py"
  ]
]);
