/* Python Field Guide · Module 4 · Production Python
   Documentation map: docs.python.org/3.13/library/{venv,logging,unittest.mock}.html
   docs.astral.sh/uv/concepts/projects/sync/ · packaging.python.org/en/latest/
   docs.pydantic.dev/latest/ · docs.pytest.org/en/stable/ · pytest-asyncio.readthedocs.io
   docs.astral.sh/ruff/ · mypy.readthedocs.io · github.com/microsoft/pyright
   pip.pypa.io/en/stable/topics/secure-installs/ · github.com/pypa/pip-audit */
(() => {
  "use strict";
  const code = (caption, lang, body) => ({caption, lang, code: body.trim()});
  const py = (caption, body) => ({caption, code: body.trim(), lang: "python"});
  const sh = (caption, body) => ({caption, code: body.trim(), lang: "bash"});
  const toml = (caption, body) => ({caption, code: body.trim(), lang: "toml"});
  const yaml = (caption, body) => ({caption, code: body.trim(), lang: "yaml"});
  const output = (caption, body) => ({caption, code: body.trim(), lang: "text"});
  const table = (...rows) => ({table: rows});
  const ask = (question, ...answer) => ({question, answer});
  const note = text => ({note: text});
  const h = heading => ({heading});
  const list = (...items) => ({list: items});
  const steps = (...items) => ({steps: items});
  const takeaway = (...items) => ({takeaway: items.length === 1 ? items[0] : items});
  const glossary = (...pairs) => ({glossary: pairs});
  const ex = (number, title, difficulty, prompt, hint, solution) => ({exercise: {number, title, difficulty, prompt, hint, solution}});
  const quiz = (...items) => ({quiz: items});
  const mcq = (question, options, answer, explanation) => ({question, options, answer, explanation});
  const lesson = (...sections) => ({sections});

  PythonGuide.register(4, [
    // =========================================================================
    // 1. Virtual environments
    // =========================================================================
    lesson([
      note("The Phase 5 ZIP includes `examples/module4/`. Run the numbered scripts from that folder. Commands for the shared `batchmeter` package start in `examples/module4/batchmeter/`. Shell commands use POSIX paths. On Windows the interpreter is normally under `.venv\\Scripts\\python.exe`."),
      "A **virtual environment** gives a Python interpreter its own project-specific installation folder and import search path, while still sharing the base Python installation's standard library. Think of it like a separate kitchen pantry inside the same house: both kitchens share the house's plumbing and electricity (the base Python interpreter and OS), but each project gets its own shelf of ingredients (third-party packages) so upgrading flour for one recipe never breaks another.",
      "It is **not** a virtual machine or container. It does not own a separate kernel, network namespace, or filesystem. When something goes wrong with imports or versions in production, skip the guesswork and ask two simple questions: **which Python executable actually ran**, and **which file on disk supplied each import**?",
      "Treat shell **activation** (`source .venv/bin/activate`) purely as a convenience for humans typing in an interactive terminal. A process manager (like `systemd`, Docker, or CI) already knows exactly which binary to run. Point it directly at `.venv/bin/python` or the installed console script so your service never depends on an operator's `PATH`, shell prompt, or login profile.",
      glossary(
        ["virtual environment", "A lightweight directory containing a Python executable link/copy, a `pyvenv.cfg` file, and an isolated `site-packages` folder for one project."],
        ["sys.prefix", "The root directory of the active environment. Inside a virtual environment it differs from `sys.base_prefix`."],
        ["sys.base_prefix", "The root directory of the underlying system or base Python installation that created the virtual environment."],
        ["site-packages", "The directory where third-party packages are installed for a given Python environment."],
        ["pyvenv.cfg", "The tiny config file inside a virtual environment that records its base Python (`home`) and whether system packages are visible."]
      )
    ], [
      h("How CPython 3.13 initializes a virtual environment"),
      steps(
        "The `venv` module creates a folder containing `pyvenv.cfg`, which stores a `home` entry pointing at the base Python directory and a policy (`include-system-site-packages`) deciding whether global packages stay hidden or visible.",
        "It places a copy or symlink of the interpreter binary inside `bin/` (or `Scripts\\` on Windows) alongside an environment-specific `site-packages` directory.",
        "During normal Python 3.13 startup, the `site` module reads `pyvenv.cfg` and rewires `sys.prefix` and `sys.path` to point at the environment's `site-packages`. (Note: starting Python 3.13 with `-S` skips `site` and can hide that distinction; Python 3.14 moved this prefix handling earlier into path initialization.)",
        "When your code imports a module, Python checks `sys.modules` first for an already-loaded object before scanning `sys.path`."
      ),
      h("What to inspect when debugging an environment"),
      table(
        ["Observation", "Meaning", "What can fool you"],
        ["`sys.executable`", "Interpreter used by the running process", "Resolving a symlink can point at a shared base binary."],
        ["`sys.prefix` vs `sys.base_prefix`", "Environment prefix and underlying interpreter prefix", "A custom loader or startup flags like `-S` can affect detection."],
        ["`sys.path`", "Ordered import locations after startup processing", "The current directory, `PYTHONPATH`, `.pth` files, and editable installs can shadow the intended package."],
        ["`sysconfig.get_path('purelib')`", "Target directory for pure-Python distributions", "It does not prove where an already-imported module came from."],
        ["`VIRTUAL_ENV`", "Shell activation hint environment variable", "It may be unset when invoked by absolute path, or stale inside a nested shell."]
      ),
      "Because imports first consult `sys.modules`, patching `sys.path` at runtime after a bad import can leave long-lived modules pointing at the old code. Always restart a fresh worker process when verifying a path fix."
    ], [
      h("Step 1: Write an environment diagnostic script"),
      py("01/environment_report.py · inspect the process that actually runs", `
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
      h("Step 2: Compare the base Python with an isolated venv"),
      sh("Compare a base process with an isolated environment · no downloads", `
python3.13 01/environment_report.py
python3.13 -m venv --without-pip .probe
.probe/bin/python -I 01/environment_report.py
`),
      output("What changes in the second report (abbreviated)", `
{
  "version": "3.13.5",
  "executable": "/path/to/examples/module4/.probe/bin/python",
  "prefix": "/path/to/examples/module4/.probe",
  "base": "/usr",
  "virtual": true,
  "config": true,
  "origin": null,
  ...
}
`),
      h("Walkthrough of what happened"),
      steps(
        "`report(\"batchmeter\")` calls `find_spec` to look up where Python *would* load `batchmeter` from without actually importing it.",
        "Comparing `sys.prefix != sys.base_prefix` checks whether the interpreter is running inside a virtual environment; checking `(root / \"pyvenv.cfg\").is_file()` confirms the marker file is present.",
        "The first command runs base `python3.13`, so `virtual` and `config` are `false`.",
        "The second command creates `.probe` quickly using `--without-pip` (no downloads needed), and the third runs `.probe/bin/python -I` so both `virtual` and `config` become `true`.",
        "The `origin` field is `null` because `batchmeter` is not installed yet. The `-I` (isolated) flag tells Python to ignore `PYTHONPATH`, other `PYTHON*` environment variables, user site-packages, and avoid prepending an unsafe script directory to `sys.path` — while still loading the virtual environment's own `site-packages`."
      )
    ], [
      h("Mistakes beginners make & operational trade-offs"),
      list(
        "**Moving or copying a venv folder:** Installed console scripts typically hardcode an absolute shebang path (like `#!/opt/build/.venv/bin/python`). Moving the venv leaves `import` working in some cases but silently breaks command launchers. Always recreate the venv at its final destination.",
        "**Copying a venv across container stages carelessly:** In multi-stage Docker builds, keep the base interpreter version, ABI, shared OS libraries, and exact installation path identical between the builder and runtime stages.",
        "**Shadowing standard library modules:** A local file named `logging.py` or `json.py` can mask Python's built-in module. Compare `find_spec` and the loaded module's `__file__` in a fresh process both inside and outside the repo directory.",
        "**Using dotted `find_spec` on untrusted names:** Calling `find_spec(\"pkg.sub\")` may import parent package `pkg` to inspect its `__path__`, executing top-level code. Only pass trusted package names.",
        "**Relying on `VIRTUAL_ENV` or activation in production:** Activation mutates a shell's `PATH` and prompt, which process managers do not need. Calling `/app/.venv/bin/python` directly is shorter, explicit, and immune to shell drift."
      )
    ], [
      takeaway(
        "A virtual environment isolates packages and `sys.path` while sharing the base interpreter's standard library — it is not a VM or container.",
        "Debug import surprises by inspecting `sys.executable`, `sys.prefix` vs `sys.base_prefix`, `sys.path`, and module `origin`/`__file__` in a fresh process.",
        "In production and CI, invoke the environment's executable directly instead of relying on shell activation or `VIRTUAL_ENV`.",
        "Never move a virtual environment across directories or hosts; recreate it at its final path."
      ),
      ask("An engineer activated the right environment, yet the running service still imports an old release. Where do you start?",
        "Capture the *service's* own `sys.executable`, `sys.prefix`, and the imported module's file origin — not the engineer's shell. Then inspect the service unit's exact startup command, working directory, and any injected `PYTHONPATH` or `.pth` files. Compare against a clean isolated invocation (`-I`) and restart the actual worker after fixing the command."),
      ask("Should a deployment reuse a cached virtual environment built on another host?",
        "No. Prefer caching downloaded wheels and recreating the virtual environment at its final path on the target host. A copied environment can break due to hardcoded absolute shebangs, mismatched shared libraries, or a different base interpreter. Always smoke-test the installed command from outside the source checkout.")
    ], [
      ex(1, "Spot the shadowed module", "Easy",
        [
          "Suppose a beginner saves a scratch script named `logging.py` inside their project folder and runs `python3.13 -c \"import logging; print(logging.__file__)\"` from that folder.",
          "Explain what Python will print, why it happens, and how running with `-I` changes the result."
        ],
        "Think about the order of `sys.path` in a normal Python invocation versus `-I` (isolated mode).",
        [
          "In a normal invocation, Python prepends the current working directory to the front of `sys.path`, so `import logging` resolves to the local `./logging.py` instead of the standard library module.",
          sh("Verify standard vs shadowed import", `
# Inside the directory with logging.py:
python3.13 -c "import logging; print(logging.__file__)"      # -> ./logging.py
python3.13 -I -c "import logging; print(logging.__file__)"   # -> /.../lib/python3.13/logging/__init__.py
`),
          "The `-I` flag prevents Python from prepending the current directory or script directory and ignores `PYTHONPATH`, so the standard library `logging` module is imported cleanly. The permanent fix is to rename the scratch file."
        ]
      ),
      ex(2, "Extend the environment check script", "Medium",
        [
          "Modify `report(package)` from `01/environment_report.py` so it also returns a boolean `\"is_isolated\"` (true when `sys.flags.isolated == 1`) and `\"virtual_env_var\"` (the value of `os.environ.get(\"VIRTUAL_ENV\")`).",
          "Predict what those two fields print when you run `.probe/bin/python -I` even if `.probe` is currently activated in your shell."
        ],
        "Remember what `-I` does to `PYTHON*` variables versus arbitrary env vars like `VIRTUAL_ENV`, and check `sys.flags`.",
        [
          py("Extended environment report snippet", `
import os
import sys

def extra_flags() -> dict[str, object]:
    return {
        "is_isolated": bool(sys.flags.isolated),
        "virtual_env_var": os.environ.get("VIRTUAL_ENV"),
    }
`),
          "Running `.probe/bin/python -I` sets `is_isolated` to `true`. Interestingly, `VIRTUAL_ENV` is still present in `os.environ` if the shell exported it, because `-I` only ignores `PYTHON*` environment variables — which proves why `VIRTUAL_ENV` is only a shell hint and not proof of isolation. Use `sys.prefix != sys.base_prefix` instead."
        ]
      ),
      ex(3, "Diagnose a broken moved venv", "Challenging",
        [
          "A CI job builds a virtual environment at `/tmp/build/.venv`, installs `batchmeter`, and tars it up. Production extracts it to `/app/.venv` and runs `/app/.venv/bin/batchmeter 1 2 3`, which fails with `bad interpreter: /tmp/build/.venv/bin/python: no such file or directory`. Meanwhile, `/app/.venv/bin/python -m batchmeter.cli 1 2 3` works.",
          "Explain **both** why one command failed and the other succeeded, and describe the clean deployment fix."
        ],
        "Compare what the generated console script's first line contains versus calling `python -m` directly.",
        [
          "When `batchmeter` was installed into `/tmp/build/.venv`, the installer wrote a wrapper script at `bin/batchmeter` with a hardcoded shebang: `#!/tmp/build/.venv/bin/python`. Moving the folder to `/app/.venv` left that stale path behind, so the OS kernel cannot find the interpreter.",
          "Calling `/app/.venv/bin/python -m batchmeter.cli` succeeds because you gave the kernel the real interpreter path directly, and `sys.prefix` resolves relative to that binary.",
          "The clean fix is to **never relocate a venv**: cache the wheels instead and run `venv` + install directly at `/app/.venv` (or build in a container stage that already uses `/app/.venv`)."
        ]
      )
    ], [
      quiz(
        mcq(
          "Which check most reliably tells you whether the *current* Python process is running inside a virtual environment?",
          [
            "Checking whether `os.environ.get(\"VIRTUAL_ENV\")` is non-empty",
            "Checking whether `sys.prefix != sys.base_prefix` (with `site` enabled)",
            "Checking whether `which python` prints a path containing `.venv`",
            "Checking whether `os.getcwd()` contains a `pyvenv.cfg` file"
          ],
          1,
          "`sys.prefix != sys.base_prefix` reflects what the running interpreter actually initialized. `VIRTUAL_ENV` can be unset when invoked by absolute path or stale in a nested shell, `which python` only inspects the shell's `PATH`, and `pyvenv.cfg` lives in the venv root rather than the project's working directory."
        ),
        mcq(
          "Why does running a service via `/app/.venv/bin/python` usually beat running `source /app/.venv/bin/activate && python` in a process manager?",
          [
            "Direct invocation automatically updates `uv.lock` before starting",
            "Activation creates a separate Linux kernel namespace for the process",
            "Direct invocation avoids depending on the operator's `PATH`, shell type, or login profile",
            "Activation disables the Python standard library inside the process"
          ],
          2,
          "Shell activation is a convenience for interactive terminals. Process managers already know which executable to launch; pointing directly at `/app/.venv/bin/python` or the console script removes shell and `PATH` assumptions."
        ),
        mcq(
          "A colleague starts Python 3.13 with `python3.13 -S` inside a virtual environment. What surprising side effect can happen?",
          [
            "The interpreter ignores `pyvenv.cfg` during `site`-module setup, which can hide the virtual environment prefix distinction",
            "Python refuses to start unless `--without-pip` was passed when creating the venv",
            "Python automatically upgrades all packages in `site-packages`",
            "Python deletes `sys.modules` before every `import` statement"
          ],
          0,
          "In CPython 3.13, the `site` module participates in prefix initialization during normal startup. Passing `-S` skips `site`, which can mask the virtual environment prefix setup (Python 3.14 later moved prefix handling into path initialization)."
        ),
        mcq(
          "You fix `sys.path` in a live worker process after it already imported the wrong version of `billing`. Why does it keep executing the old code?",
          [
            "`sys.path` is read-only after Python boots",
            "Python refuses to import from `site-packages` more than once per host",
            "`find_spec` permanently locks files on disk until reboot",
            "Python checks `sys.modules` first and reuses the already-loaded module object"
          ],
          3,
          "Imports consult `sys.modules` before searching `sys.path`. Once a module is loaded, changing `sys.path` does not swap out references already held in memory. Always test path fixes in a fresh worker process."
        )
      )
    ]),

    // =========================================================================
    // 2. pip and uv
    // =========================================================================
    lesson([
      "Managing dependencies involves three distinct jobs that beginners often blur together: **resolution** (picking a compatible set of package versions), **installation** (unpacking artifacts into one environment), and **locking** (recording the exact resolved decisions so future installs match). Think of it like ordering groceries for a dinner party: your recipe lists ranges ('2–4 tomatoes'), resolution picks exact brands and sizes in stock, the lockfile is your itemized receipt, and installation is actually putting the bags in your fridge.",
      "Even with a lockfile, a running environment can still **drift** through manual `pip install` commands, a different target platform, or an editable source tree. Adopt a single project workflow with one authoritative dependency declaration (`pyproject.toml`) and one reviewed lockfile (`uv.lock`). If another tool requires `requirements.txt`, **export** it from the lockfile and document which dependency groups and target platform it covers.",
      glossary(
        ["resolver", "The solver that selects package versions satisfying all direct and transitive version ranges, platform markers, and Python version constraints."],
        ["wheel", "A pre-built `.whl` archive ready to unzip straight into `site-packages` without running a compiler or build backend."],
        ["lockfile", "A generated file (such as `uv.lock`) that records the exact resolved versions, markers, and artifact hashes for reproducible installs."],
        ["editable install", "An install mode that links `site-packages` back to your source folder so code edits take effect immediately without reinstalling."],
        ["constraint file", "A pip file that caps allowed versions for packages *if* they are requested, without requesting their installation on its own."]
      )
    ], [
      h("How resolution and installation actually work"),
      steps(
        "The resolver reads your declared dependencies, their transitive dependencies, environment markers (like OS or Python version), and `requires-python`. If two branches conflict, it **backtracks** to try older compatible versions.",
        "Each chosen version needs a concrete distribution for your target Python ABI, OS, and CPU architecture.",
        "If a compatible **wheel** exists, the installer unpacks it directly. If not, the installer falls back to building from a source distribution (sdist) inside a separate isolated build environment that pulls in its own build dependencies."
      ),
      h("Comparing pip and uv operations"),
      table(
        ["Operation", "Contract"],
        ["`python -m pip install`", "Installs requested requirements into the selected interpreter. Existing unrelated packages stay installed."],
        ["`pip` constraints (`-c`)", "Limits candidate versions for packages that are otherwise requested. A constraint alone does not install anything."],
        ["`uv lock`", "Resolves project metadata into `uv.lock`. Existing compatible selections are normally preferred."],
        ["`uv sync --locked`", "Requires an up-to-date lockfile and synchronizes the environment to match. By default `sync` removes extraneous packages."],
        ["`uv run --locked`", "Checks lock freshness and prepares the environment before running a command. By default `run` can retain extra packages."],
        ["`--frozen`", "Uses the existing lockfile without checking whether `pyproject.toml` changed. This can hide drift if used carelessly."]
      ),
      "The `batchmeter` lab package has **no runtime dependencies** by design, so its lockfile is tiny and easy to inspect. Remember that external dev tools and the PEP 517 build backend are separate concerns — always run release checks in a clean environment rather than trusting whatever happens to be installed on your laptop."
    ], [
      h("Step 1: Verify, sync, and run with uv"),
      sh("Shared project · verify, sync and execute with uv", `
uv lock --check
uv sync --locked --no-dev --no-editable
uv run --locked --no-editable batchmeter 12 8 5
uv tree --locked
`),
      output("Expected CLI output", `
25
`),
      "Compare the executable under `.venv/bin` with the environment report from Lesson 1. During everyday coding, `uv` normally installs your project **editable** so edits appear instantly. Passing `--no-editable` installs the built package into `site-packages`, which matches what users actually receive in a wheel.",
      h("Step 2: Offline wheel install with pip (after building in Lesson 4)"),
      sh("Alternative wheel installation · after building in Lesson 4", `
python3.13 -m venv .wheel-check
.wheel-check/bin/python -m pip install --no-index --find-links=dist batchmeter==0.1.0
.wheel-check/bin/python -m pip check
.wheel-check/bin/batchmeter 12 8 5
`),
      "`--no-index --find-links=dist` forces `pip` to install strictly from your local `dist/` directory without touching PyPI, and `pip check` verifies no installed package has broken dependency constraints.",
      h("Step 3: Layered Docker build with uv"),
      code("batchmeter/Dockerfile · cache dependencies separately from application source", "bash", `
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
      h("Walkthrough of the Dockerfile"),
      steps(
        "It copies only the `uv` binary from the official image and sets `UV_PYTHON_DOWNLOADS=never` (use the container's Python) and `UV_LINK_MODE=copy` (avoid hard-linking across overlay/cache filesystems).",
        "Layer 1 copies only `pyproject.toml` and `uv.lock`, then runs `uv sync --locked --no-dev --no-install-project`. As long as dependencies do not change, Docker reuses this cached layer.",
        "Layer 2 copies `src/` and runs `uv sync --locked --no-dev --no-editable` to install `batchmeter` cleanly.",
        "It drops privileges to non-root `USER 10001:10001` and invokes `/app/.venv/bin/batchmeter` directly — no shell activation required.",
        "Build from the `batchmeter` directory using a BuildKit-capable engine. For reproducible production releases, pin base and tool image tags to reviewed digests. This example uses readable version tags and assumes project metadata needs no extra files."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Treating `pip freeze` as a project lockfile:** `pip freeze` dumps one flat snapshot of an environment. It can accidentally capture local paths or ad-hoc dev tools and forgets *why* each transitive package was pulled in. Keep declared inputs (`pyproject.toml`) separate from resolver output (`uv.lock`).",
        "**Using `--frozen` blindly in CI:** `--frozen` skips checking whether `pyproject.toml` matches `uv.lock`, allowing a developer to add a dependency without updating the lock and still get a green build.",
        "**Mixing manual `pip install` into a `uv`-managed venv:** Running `uv sync` later will silently wipe out extra packages installed manually by `pip`.",
        "**Assuming a cache hit guarantees identical dependencies:** Always pin tool versions (`uv`), record the interpreter and platform, and review isolated build dependencies too.",
        "**Skipping hash or wheel checks per target:** Use hashes (`--require-hashes`) for controlled `pip` installs, and verify wheel availability on every OS/architecture you actually deploy to."
      )
    ], [
      takeaway(
        "Keep one authoritative declaration (`pyproject.toml`) and one reviewed lockfile (`uv.lock`); export `requirements.txt` only when downstream tools need it.",
        "`uv sync --locked` verifies freshness and removes extraneous packages, while `--frozen` skips the freshness check and can hide drift.",
        "Use `--no-editable` in CI and Docker images so tests exercise the same layout users install from a wheel.",
        "Layer Dockerfiles so dependency installation caches separately from `src/` edits, and verify wheel availability on the target platform."
      ),
      ask("A developer edits pyproject.toml without running uv lock, yet CI still passes using --frozen. What is missing?",
        "CI skipped freshness verification. Add `uv lock --check` or switch the sync step to `--locked`. Reserve `--frozen` strictly for deliberate workflows where a prior step already verified that `pyproject.toml` and `uv.lock` match — reject stale locks instead of silently re-resolving during deployment."),
      ask("Why does the exact same lockfile install in seconds on one Linux image and take minutes on another?",
        "Compare the Python ABI, C standard library (`glibc` vs `musl` on Alpine), CPU architecture, and available wheel tags. The slower image likely lacks a compatible pre-built wheel and fell back to compiling from source. Inspect the installer logs, build dependencies, and cache hits, then either switch to a wheel-compatible base image or pre-build approved wheels for that target.")
    ], [
      ex(1, "Constraints vs requirements in pip", "Easy",
        [
          "A teammate writes `urllib3<2.3` inside `constraints.txt` and runs `python -m pip install -c constraints.txt requests` in a fresh venv, then switches to `python -m pip install -c constraints.txt` (with no package name). Explain what happens in each command."
        ],
        "Remember the contract table: does a constraint *request* installation on its own?",
        [
          "In the first command, `requests` is requested and depends on `urllib3`, so pip installs `requests` while constraining `urllib3` below `2.3`.",
          "In the second command, nothing is actually requested! A constraint file only limits versions for packages that are *already* requested, so pip installs nothing (or prints an error/no-op depending on flags)."
        ]
      ),
      ex(2, "Audit a Dockerfile layer cache", "Medium",
        [
          "Look at the `batchmeter/Dockerfile` in Section 3. Suppose you fix a typo in `src/batchmeter/cli.py` and rebuild the image. Which `RUN` layers re-execute, and why does the first `RUN` pass `--no-install-project`?"
        ],
        "Docker invalidates a layer and every layer below it the moment a `COPY` input changes.",
        [
          "The first `RUN uv sync --locked --no-dev --no-install-project` stays **cached** because neither `pyproject.toml` nor `uv.lock` changed.",
          "The `COPY src ./src` layer invalidates, so only the second `RUN uv sync --locked --no-dev --no-editable` re-runs to build and install your updated `src/` code. Passing `--no-install-project` in the first step ensures third-party dependencies are installed even before `src/` has been copied into the image."
        ]
      ),
      ex(3, "Choose the right uv flag for CI vs local dev", "Challenging",
        [
          "You want three separate commands: (a) a CI check that fails fast if someone forgot to re-lock, (b) a production container install that removes any stray packages and mirrors the shipped wheel, and (c) an offline step in a downstream container where `pyproject.toml` was deliberately *not* changed and you already verified the lock in an earlier stage. Which `uv` command/flags fit each case, and what subtle risk applies to `uv run`?"
        ],
        "Contrast `--locked`, `--frozen`, `--no-editable`, `uv sync`, and `uv run`.",
        [
          list(
            "**(a) CI freshness check:** `uv lock --check` (fails immediately if `pyproject.toml` and `uv.lock` disagree).",
            "**(b) Production install:** `uv sync --locked --no-dev --no-editable` (verifies lock, excludes dev groups, drops extra packages, installs non-editably).",
            "**(c) Pre-verified offline stage:** `uv sync --frozen --no-dev --no-editable` (skips metadata re-check because an earlier stage already verified it)."
          ),
          "The subtle trap with `uv run --locked` is that while it checks lock freshness, by default it can **retain** extraneous packages already present in the environment, whereas `uv sync --locked` actively removes them."
        ]
      )
    ], [
      quiz(
        mcq(
          "What is the key difference between `uv sync --locked` and `uv sync --frozen`?",
          [
            "`--frozen` deletes `uv.lock` after installation; `--locked` keeps it",
            "`--locked` installs packages editably; `--frozen` always builds wheels",
            "`--locked` fails if `uv.lock` is out of date with `pyproject.toml`; `--frozen` uses the existing lock without checking freshness",
            "`--frozen` installs dev dependencies automatically; `--locked` skips them"
          ],
          2,
          "`--locked` asserts that `uv.lock` accurately reflects `pyproject.toml` before syncing. `--frozen` trusts the lockfile as-is without checking metadata, which can mask drift if someone changed `pyproject.toml`."
        ),
        mcq(
          "Why is `pip freeze > requirements.txt` a poor substitute for a project declaration plus a lockfile?",
          [
            "It dumps one flat environment snapshot that can include accidental tools or local paths and hides why each transitive package was selected",
            "`pip freeze` cannot list packages installed from wheels",
            "`pip freeze` always omits the Python standard library version",
            "`pip` refuses to install files generated by `pip freeze`"
          ],
          0,
          "`pip freeze` records *what happens to sit in one environment*, mixing direct dependencies, transitive ones, and accidental developer tools with no dependency graph or group separation."
        ),
        mcq(
          "In the `batchmeter` Dockerfile, what does `--no-editable` accomplish during the final `uv sync`?",
          [
            "It prevents Docker from creating a `.venv` folder",
            "It installs the package into `site-packages` like a shipped wheel rather than linking back to `src/`",
            "It disables dependency hash verification",
            "It makes `pyproject.toml` read-only inside the container"
          ],
          1,
          "A non-editable install materializes the package inside `site-packages`, closely approximating the artifact end users actually install rather than reading directly out of a mutable checkout."
        ),
        mcq(
          "A package installs in 3 seconds on Debian (`python:3.13-slim`) but stalls for 4 minutes on Alpine Linux (`python:3.13-alpine`). What is the most likely reason?",
          [
            "Alpine deletes the pip cache between every dependency",
            "`uv.lock` only stores Linux wheels for Debian",
            "Alpine uses `musl` libc, so no matching pre-built wheel was found and the installer started compiling from source",
            "Python 3.13 cannot run inside Alpine containers"
          ],
          2,
          "Pre-built Linux wheels commonly target `manylinux` (`glibc`). On `musl`-based images like Alpine, installers often fall back to compiling packages from source distributions (sdist), which takes far longer and requires build tools."
        )
      )
    ]),

    // =========================================================================
    // 3. pyproject.toml
    // =========================================================================
    lesson([
      "`pyproject.toml` is the single configuration dashboard at the root of a modern Python project. Think of it like the front binder of a restaurant: one section tells the construction crew what tools are needed to build the kitchen (`[build-system]`), another prints the menu for customers (`[project]`), and separate tabbed folders hold notes for the health inspector, dishwasher, and accountant (`[tool.ruff]`, `[tool.mypy]`, `[tool.pytest.ini_options]`).",
      "Crucially, **different tools read different sections**. A Ruff formatter setting has zero effect on which dependencies your published wheel asks for, and your build backend is not automatically installed for people who install your finished wheel.",
      "Treat `pyproject.toml` as **source code** and inspect the built wheel's `METADATA` file as **output**. Comparing the two catches typos, mismatches, and surprises between what you intended and what installers actually read.",
      glossary(
        ["PEP 518", "The standard defining `[build-system].requires` — the packages needed to bootstrap the build backend."],
        ["PEP 517", "The standard defining `[build-system].build-backend` — the interface frontends call to build wheels and sdists."],
        ["PEP 621", "The standard defining `[project]` metadata such as `name`, `version`, `requires-python`, and `dependencies`."],
        ["build isolation", "Creating a temporary clean environment containing only `build-system.requires` while running the build backend."],
        ["dependency-groups", "Standardized local-only groups (like tests or linters) that are not published as installable wheel extras."]
      )
    ], [
      h("Who reads each table in pyproject.toml"),
      table(
        ["Standard or table", "Responsibility"],
        ["PEP 518 · `build-system.requires`", "Bootstraps the packages needed to run the build backend."],
        ["PEP 517 · `build-backend`", "Defines the frontend/backend hook interface for metadata, wheels, and source distributions."],
        ["PEP 621 · `project`", "Declares standardized package metadata: `name`, `version`, `requires-python`, and runtime `dependencies`."],
        ["`project.optional-dependencies`", "Publishes named extras (e.g., `pkg[postgres]`) that consumers can opt into."],
        ["`dependency-groups`", "Groups local development tools (like pytest or ruff) without publishing them as wheel extras."],
        ["`tool.*`", "Namespaced settings read only by the matching tool. Each tool loads its own section."]
      ),
      h("Dynamic fields and choosing a build backend"),
      list(
        "**Dynamic metadata:** If a field like `version` is computed dynamically (for example from Git tags), list `version` in `dynamic = [\"version\"]` and configure your backend to provide it. Never declare both a static value and list the same field in `dynamic`.",
        "**Build isolation is not a sandbox:** Frontends install `build-system.requires` into a temporary environment, but building still *executes* arbitrary Python backend code on your machine.",
        "**Common build backends:** `hatchling` works cleanly for conventional pure-Python layouts with explicit file selection. `setuptools` excels at legacy and C-extension projects. `maturin` builds Rust-backed Python extensions. Our lab uses `uv_build` for a conventional pure-Python `src` layout matched to the local `uv` frontend."
      )
    ], [
      h("Step 1: Inspect the complete batchmeter pyproject.toml"),
      toml("batchmeter/pyproject.toml · complete project and tool configuration", `
[build-system]
requires = ["uv_build>=0.13.15,<0.14"]
build-backend = "uv_build"

[project]
name = "batchmeter"
version = "0.1.0"
description = "Validate and summarize bounded batches of integer counts"
requires-python = ">=3.13"
dependencies = []

[project.scripts]
batchmeter = "batchmeter.cli:main"

[tool.ruff]
target-version = "py313"
line-length = 88

[tool.ruff.lint]
select = ["E4", "E7", "E9", "F", "I", "B", "UP"]

[tool.mypy]
python_version = "3.13"
strict = true
warn_unused_configs = true

[tool.pyright]
pythonVersion = "3.13"
typeCheckingMode = "strict"
include = ["src"]

[tool.pytest.ini_options]
addopts = "-ra --strict-markers --strict-config"
testpaths = ["tests"]
markers = ["integration: checks the installed CLI"]
asyncio_mode = "strict"
`),
      h("Step 2: Cross-check declared metadata against the built wheel"),
      py("03/metadata_check.py · compare the declaration with built wheel metadata", `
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
      sh("Build the wheel and run the metadata contract check", `
cd batchmeter && uv build
python3.13 ../03/metadata_check.py
`),
      output("Expected output", `
batchmeter 0.1.0 >=3.13
`),
      h("Walkthrough"),
      steps(
        "Python 3.11+ includes `tomllib` in the standard library (opened in binary mode `\"rb\"` as required by the TOML spec) to parse `pyproject.toml`.",
        "A wheel is just a ZIP archive, so `ZipFile` opens it directly and finds the single `.dist-info/METADATA` file inside.",
        "`email.parser.BytesParser` parses RFC 822–style key/value headers (`Name`, `Version`, `Requires-Python`) and compares them against `[project]`.",
        "This lab test compares exact static strings. For general-purpose tooling, canonicalize package names, version specifiers, and environment markers before comparing. Note also that the `asyncio_mode = \"strict\"` setting assumes `pytest-asyncio` is installed in the test environment."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Importing your app inside a build hook:** During build isolation, runtime packages are *not* installed. If your build script imports your app just to read `__version__`, the build crashes or pulls in heavyweight dependencies. Prefer static metadata or a backend version provider.",
        "**Silent typos in `[tool.*]` tables:** TOML dotted keys automatically create nested tables, and tools rarely complain about misspelled sibling tables (e.g., `[tool.myyp]`). Always verify each tool actually picks up your config from the right project root.",
        "**Forgetting to bound `build-system.requires`:** `batchmeter` bounds `uv_build>=0.13.15,<0.14` to match its pinned frontend. Review that range whenever you upgrade `uv`.",
        "**Putting test tools in `project.optional-dependencies`:** Optional extras become part of your public package contract. Use `[dependency-groups]` for internal dev/test tools so they are never advertised as wheel extras."
      )
    ], [
      takeaway(
        "`pyproject.toml` houses separate contracts for build tooling (`[build-system]`), installers (`[project]`), local dev (`[dependency-groups]`), and individual tools (`[tool.*]`).",
        "Treat `pyproject.toml` as source and the built wheel's `.dist-info/METADATA` as the real output installers consume.",
        "Never declare a field both statically and inside `dynamic`.",
        "Build isolation separates build dependencies from runtime ones, but it executes backend code — it is not a security sandbox."
      ),
      ask("A dependency appears under build-system.requires, yet the installed application fails with ModuleNotFoundError when importing it. Why?",
        "The installer only provisioned `build-system.requires` inside the temporary build environment to run the build backend. Any package your code needs at runtime must be declared in `project.dependencies` (or a documented extra in `project.optional-dependencies`). Rebuild and inspect `Requires-Dist` inside `.dist-info/METADATA` to verify."),
      ask("How would you prove a source archive (sdist) is enough for users who do not have access to your Git repository?",
        "Build the sdist, then build a wheel *from that sdist* in a clean isolated directory with no `.git` folder present, and finally install and run the CLI outside the checkout. This catches missing package data, header files, generated assets, and fragile Git-based version derivation.")
    ], [
      ex(1, "Classify each pyproject.toml entry", "Easy",
        [
          "Where should each of the following live in `pyproject.toml`: (a) `pytest` for local CI runs, (b) `pydantic` imported by your library's runtime code, (c) `hatchling` used to produce wheels, and (d) `line-length = 88` for Ruff?"
        ],
        "Distinguish who consumes each item: build backend, end user, local developer, or a single tool.",
        [
          list(
            "**(a) `pytest`:** `[dependency-groups]` (local dev tool, not a public extra).",
            "**(b) `pydantic`:** `[project].dependencies` (required at runtime by consumers).",
            "**(c) `hatchling`:** `[build-system].requires` (with `build-backend = \"hatchling.build\"`).",
            "**(d) `line-length = 88`:** `[tool.ruff]` (namespaced strictly for Ruff)."
          )
        ]
      ),
      ex(2, "Check Requires-Dist in metadata_check.py", "Medium",
        [
          "Extend `verify(root)` in `03/metadata_check.py` so it reads `project.get(\"dependencies\", [])` and asserts that `meta.get_all(\"Requires-Dist\") or []` contains every declared dependency name."
        ],
        "Remember that `BytesParser` supports `get_all()` for repeated headers like `Requires-Dist`, and returns `None` when a header is absent.",
        [
          py("Checking Requires-Dist headers", `
declared = project.get("dependencies", [])
built_reqs = meta.get_all("Requires-Dist") or []
if len(declared) == 0 and built_reqs:
    raise ValueError(f"unexpected runtime deps: {built_reqs}")
for dep in declared:
    if dep not in built_reqs:
        raise ValueError(f"missing Requires-Dist entry: {dep}")
`),
          "Notice that for a real project with version specifiers or extras (which add `; extra == ...`), you should parse requirements with `packaging.requirements.Requirement` and canonicalize names before comparing."
        ]
      ),
      ex(3, "Spot the invalid dynamic version config", "Challenging",
        [
          "A developer writes the following snippet in `pyproject.toml`, expecting the backend to overwrite `version` with the Git tag at build time:",
          toml("Invalid dynamic version snippet", `
[project]
name = "demo"
version = "0.0.0"
dynamic = ["version"]
`),
          "Explain why PEP 621 frontends reject this and how to fix it."
        ],
        "Can a field be both statically declared and dynamic in the same `[project]` table?",
        [
          "PEP 621 explicitly forbids listing a field in `dynamic` if it is already defined statically in `[project]`. Build frontends fail fast with a metadata validation error so there is never ambiguity about which value wins.",
          "Fix it by choosing **one** source of truth: either remove `dynamic = [\"version\"]` and update the static `version` string, **or** remove `version = \"0.0.0\"` and configure your build backend's dynamic version provider (and verify the resulting `.dist-info/METADATA` has the expected `Version` header)."
        ]
      )
    ], [
      quiz(
        mcq(
          "Which PEP standardizes the `[project]` table (name, version, `requires-python`, `dependencies`) in `pyproject.toml`?",
          [
            "PEP 621",
            "PEP 517",
            "PEP 518",
            "PEP 440"
          ],
          0,
          "PEP 621 defines the `[project]` metadata table. PEP 518 covers `[build-system].requires`, PEP 517 covers the build backend hook interface, and PEP 440 defines version syntax and ordering."
        ),
        mcq(
          "Why does `batchmeter` open `pyproject.toml` with `.open(\"rb\")` when calling `tomllib.load(stream)`?",
          [
            "Because `pyproject.toml` is a ZIP archive",
            "Because `tomllib.load` requires a binary stream (TOML files are strictly UTF-8)",
            "Because Python 3.13 removed text mode from `Path.open`",
            "Because `.dist-info/METADATA` can only be parsed in binary mode"
          ],
          1,
          "The TOML specification mandates UTF-8 encoding, so Python's standard library `tomllib.load()` expects a binary file object (`\"rb\"`) and decodes UTF-8 itself."
        ),
        mcq(
          "What is the best place for internal test and lint tools like `pytest` and `ruff` so they are not published as installable wheel extras?",
          [
            "`[build-system].requires`",
            "`[project].optional-dependencies`",
            "`[project].scripts`",
            "`[dependency-groups]`"
          ],
          3,
          "`[dependency-groups]` groups local development tools without exposing them as public wheel extras (`pkg[dev]`) or build-backend bootstrap requirements."
        ),
        mcq(
          "Which statement about PEP 517 build isolation is accurate?",
          [
            "It runs the build backend inside a kernel sandbox with no filesystem access",
            "It guarantees the installed wheel contains zero vulnerabilities",
            "It provisions `build-system.requires` in a separate temporary environment, though backend code still executes normally",
            "It automatically copies `[tool.ruff]` settings into `.dist-info/METADATA`"
          ],
          2,
          "Build isolation prevents your local site-packages from polluting the build by installing `build-system.requires` separately, but it is **not** a security sandbox — backend hooks still execute Python code."
        )
      )
    ]),

    // =========================================================================
    // 4. Package development
    // =========================================================================
    lesson([
      "The **release unit** of a Python project is the built artifact a user actually installs — never your Git repository. A repo holds tests, CI configs, notebooks, and scratch files that should stay out of the shipped package. A `src/` layout places importable code inside `src/your_package/` so running tests from the repo root cannot accidentally import the raw working copy instead of the installed wheel.",
      "Design a **thin command-line interface (CLI)**. Parse arguments, pass clean typed values into your domain function, and turn expected domain errors into clear exit codes. That keeps your business logic cleanly importable by other Python callers and easy to unit-test without spawning a shell.",
      glossary(
        ["src layout", "Placing the importable package under `src/<pkg>/` so tools and tests import the *installed* package rather than the checkout root."],
        ["sdist", "Source distribution (`.tar.gz`) containing source inputs needed to build a wheel, potentially requiring compilers or a build backend."],
        ["RECORD", "The manifest inside `.dist-info/` listing every file installed by a wheel alongside its SHA-256 hash and byte size."],
        ["entry point", "A metadata mapping (such as `[project.scripts]`) telling installers to generate an executable command launcher."],
        ["py.typed", "An empty marker file (PEP 561) inside a package telling static type checkers that the package ships inline type annotations."]
      )
    ], [
      h("Inside a built wheel"),
      "A `.whl` file is a ZIP archive containing your importable Python files plus a `.dist-info/` metadata folder. Three key files live inside `.dist-info/`: `METADATA` (name, version, dependencies), `WHEEL` (compatibility tags), and `RECORD` (inventory of installed files with hashes and sizes). An `sdist`, by contrast, stores the raw source inputs needed to build that wheel.",
      h("Boundaries to verify before releasing"),
      table(
        ["Boundary", "What to verify"],
        ["`batchmeter-0.1.0-py3-none-any.whl`", "Pure-Python wheel tag (`py3`, any ABI, any OS). `Requires-Python` independently restricts installation to 3.13+."],
        ["`project.scripts`", "Installers generate a console launcher calling `batchmeter.cli:main` and use its return integer as the exit status."],
        ["`src/batchmeter/py.typed`", "Signals to mypy/Pyright that this installed package provides inline typing information."],
        ["Editable install", "Great for rapid coding, but can mask omitted files and broken packaging declarations."],
        ["Private index", "Configure approved origins and credentials outside source files. Review how overlapping package names are resolved."]
      ),
      h("Versioning and compatibility"),
      "Semantic versioning (`MAJOR.MINOR.PATCH`) communicates compatibility promises to humans, while Python installers parse and sort versions strictly using **PEP 440**. Installers cannot infer business compatibility automatically. Define your public surface explicitly — exit codes, CLI output, config keys, serialized fields, and import paths — and document a clear stability policy for pre-1.0 releases."
    ], [
      h("Step 1: Domain API with bounded validation"),
      py("batchmeter/src/batchmeter/__init__.py · bounded domain operation", `
"""Operations for batch counters."""

from collections.abc import Iterable


def total(counts: Iterable[int], *, limit: int = 10_000) -> int:
    if limit < 1:
        raise ValueError("limit must be positive")
    result = 0
    for index, value in enumerate(counts):
        if index >= limit:
            raise ValueError("batch too large")
        if type(value) is not int or value < 0:
            raise ValueError("expected a nonnegative integer")
        result += value
    return result
`),
      h("Step 2: Thin CLI entry point"),
      py("batchmeter/src/batchmeter/cli.py · installed entry point", `
import argparse
from collections.abc import Sequence

from batchmeter import total


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="batchmeter")
    parser.add_argument("counts", type=int, nargs="+")
    args = parser.parse_args(argv)
    try:
        print(total(args.counts))
    except ValueError as error:
        parser.error(str(error))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
`),
      h("Step 3: Build and smoke-test the wheel in a clean venv"),
      sh("Build and smoke-test the wheel from a clean directory", `
uv build
python3.13 ../03/metadata_check.py
uv venv --python 3.13 .smoke
uv pip install --python .smoke/bin/python --no-index dist/*.whl
.smoke/bin/batchmeter 4 5 6
.smoke/bin/python -I -c 'import batchmeter; print(batchmeter.__file__)'
`),
      output("Expected smoke-test output", `
15
/path/to/examples/module4/batchmeter/.smoke/lib/python3.13/site-packages/batchmeter/__init__.py
`),
      h("Walkthrough"),
      steps(
        "`total()` uses `type(value) is not int` (instead of `isinstance`) on purpose: in Python `bool` is a subclass of `int`, so `isinstance(True, int)` is `True`, whereas `type(True) is not int` rejects booleans cleanly.",
        "`total()` stops immediately upon reading element `limit`, protecting memory when given a huge generator. Note that `argparse` already holds the full CLI argument list in memory, so the API limit is not an ingress byte limit.",
        "`cli.main()` catches `ValueError` and delegates to `parser.error()`, which prints the message to stderr and exits with status `2` (standard CLI misuse exit code).",
        "The smoke test installs the wheel into `.smoke`, runs `batchmeter 4 5 6` (printing `15`), and verifies with `-I` that Python imported `batchmeter` from `.smoke/.../site-packages`, not from `src/`."
      ),
      h("Step 4: Explicit private registry routing with uv"),
      toml("Private registry pattern · separate example for an organization-owned dependency", `
[[tool.uv.index]]
name = "internal"
url = "https://packages.example.org/simple"
explicit = true

[tool.uv.sources]
company-events = { index = "internal" }
`),
      "This reserved example domain shows how to bind an internal package exclusively to your private index (`explicit = true`). Keep credentials in your deployment environment, never in `pyproject.toml`. Remember that `[tool.uv]` routing is local to `uv` — downstream consumers of a published wheel need their own index configuration."
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Dependency confusion via `--extra-index-url`:** Mixing public PyPI and a private registry with `pip --extra-index-url` lets a public package with the same name compete with your internal package. Prefer one controlled proxy or explicit package-to-index routing (`explicit = true`), and test overlapping names in isolation.",
        "**Trusting repo imports over wheel tests:** Importing from `src/` proves nothing about whether `py.typed`, package data files, or console scripts actually made it into the wheel. Always install into a fresh venv and test outside the checkout.",
        "**Overwriting a published version in place:** Never mutate or re-upload an existing version tag. Always cut a new version with traceable provenance.",
        "**Forgetting `bool` is an `int`:** Using `isinstance(x, int)` lets `True` and `False` slip in as `1` and `0`. Use `type(x) is int` when exact integer identity matters."
      )
    ], [
      takeaway(
        "The release unit is the built wheel, not your repository; a `src/` layout prevents tests from accidentally importing an uninstalled working copy.",
        "Keep CLI wrappers thin so domain functions stay typed, reusable, and easy to test directly.",
        "Smoke-test every wheel in a clean environment outside the checkout — check the console launcher, exit codes, and `batchmeter.__file__`.",
        "Route internal packages explicitly (`explicit = true`) to prevent dependency confusion with public registries."
      ),
      ask("A wheel installs cleanly, yet its batchmeter CLI command is nowhere to be found. Which two layers should you inspect?",
        "First inspect the wheel's `.dist-info/entry_points.txt` and `[project.scripts]` declaration to verify the launcher was actually generated. Second, locate the environment's `bin/` (or `Scripts\\`) directory and compare it with your `PATH`. Run the launcher by absolute path to isolate shell configuration issues."),
      ask("A JSON output field was renamed even though no Python function signature changed. Does that require compatibility planning?",
        "Yes, if downstream clients parse that serialized JSON field. Public API includes wire formats, exit statuses, and config keys — not just Python signatures. Provide a transition period or versioned schema, publish migration guidance, test an older consumer against the candidate wheel, and pick the version bump from your compatibility policy.")
    ], [
      ex(1, "Trace exit codes and bool rejection", "Easy",
        [
          "Predict what `batchmeter.cli.main([\"4\", \"-2\"])` does and what `total([True, 5])` raises. Explain the exact line in `batchmeter` responsible for each result."
        ],
        "Check `parser.error(...)` in `cli.py` and the `type(value) is not int` guard in `__init__.py`.",
        [
          "`main([\"4\", \"-2\"])` parses `counts = [4, -2]`, calls `total([4, -2])`, which raises `ValueError(\"expected a nonnegative integer\")`. `cli.main` catches it and calls `parser.error(str(error))`, writing the error to stderr and raising `SystemExit(2)`.",
          "`total([True, 5])` raises `ValueError(\"expected a nonnegative integer\")` because `type(True) is not int` is `True` (even though `isinstance(True, int)` would have been `True`)."
        ]
      ),
      ex(2, "Decode a wheel filename", "Medium",
        [
          "Break down every component of `batchmeter-0.1.0-py3-none-any.whl`. If `Requires-Python` is `>=3.13`, can `pip` on Python 3.12 install that wheel?"
        ],
        "Wheel tags follow `{dist}-{version}-{python}-{abi}-{platform}.whl`, and `Requires-Python` is checked separately.",
        [
          list(
            "`batchmeter`: distribution name",
            "`0.1.0`: PEP 440 version",
            "`py3`: compatible with Python 3.x (pure Python)",
            "`none`: no specific CPython ABI tag",
            "`any`: platform-independent (Linux, macOS, Windows)"
          ),
          "Even though the filename tag says `py3`, `pip` on Python 3.12 will **reject** it because `.dist-info/METADATA` declares `Requires-Python: >=3.13`."
        ]
      ),
      ex(3, "Design a safe private registry rule", "Challenging",
        [
          "Your company publishes an internal package `acme-auth` on `https://packages.internal.example/simple`. A developer suggests passing `--extra-index-url https://packages.internal.example/simple` to `pip` on top of PyPI. Explain the security risk and show the `uv` configuration pattern that avoids it."
        ],
        "What happens if an attacker uploads a higher-version `acme-auth==99.0.0` to public PyPI?",
        [
          "With `--extra-index-url`, `pip` treats PyPI and the private index as an unordered pool and picks the highest compatible version across both — so an attacker publishing `acme-auth==99.0.0` on PyPI can hijack installs (dependency confusion).",
          toml("Explicit routing in pyproject.toml", `
[[tool.uv.index]]
name = "internal"
url = "https://packages.internal.example/simple"
explicit = true

[tool.uv.sources]
acme-auth = { index = "internal" }
`),
          "Setting `explicit = true` ensures `uv` never checks that index for unmapped packages, and `[tool.uv.sources]` routes `acme-auth` *exclusively* to `internal`."
        ]
      )
    ], [
      quiz(
        mcq(
          "Why does a `src/` layout prevent a common testing mistake?",
          [
            "It compiles pure Python into C automatically",
            "It forces Python to skip `.dist-info/METADATA` checks",
            "It stops tests run from the repository root from accidentally importing the raw working copy instead of the installed package",
            "It disables editable installs completely"
          ],
          2,
          "With a flat layout, running `pytest` from the repo root puts the package directory directly on `sys.path`, so tests can pass even when files are missing from the built wheel. A `src/` layout avoids that accidental import."
        ),
        mcq(
          "In `batchmeter/__init__.py`, why is `type(value) is not int` used instead of `not isinstance(value, int)`?",
          [
            "Because `bool` subclasses `int`, so `isinstance(True, int)` evaluates to `True`",
            "Because `isinstance` does not work inside `enumerate` loops",
            "Because `type()` is required by PEP 561",
            "Because `isinstance` rejects negative integers"
          ],
          0,
          "In Python, `True` and `False` are instances of `int`. Checking `type(value) is not int` rejects booleans that would otherwise be summed as `1` and `0`."
        ),
        mcq(
          "Which file inside a wheel's `.dist-info/` directory inventories every installed file along with its size and hash?",
          [
            "`WHEEL`",
            "`RECORD`",
            "`py.typed`",
            "`entry_points.txt`"
          ],
          1,
          "`RECORD` lists all installed files with their hashes and byte sizes. `WHEEL` holds compatibility tags, `entry_points.txt` maps console scripts, and `py.typed` lives inside the package directory itself."
        ),
        mcq(
          "You want `mypy` and `Pyright` to recognize that your *installed* wheel includes inline type annotations. What must ship inside the package?",
          [
            "A `[tool.mypy]` table copied into `RECORD`",
            "A `pyi.json` manifest in the repository root",
            "A `dynamic = [\"types\"]` entry in `pyproject.toml`",
            "A `src/batchmeter/py.typed` marker file inside the wheel"
          ],
          3,
          "PEP 561 requires a `py.typed` marker file inside the installed package directory so downstream type checkers trust its inline annotations."
        )
      )
    ]),

    // =========================================================================
    // 5. Logging
    // =========================================================================
    lesson([
      "A production log record is a **structured event** with a stable name (like `batch.accepted`) and a deliberately small set of fields — not a diary entry. Humans read it during an incident, and log queries count it across millions of requests. Think of it like an airport flight board: standardized columns (`time`, `level`, `event`, `request_id`, `count`) let both people and machines filter instantly.",
      "Keep **request context** separate from the **logger**. A single module logger lives for the whole process, while each async task carries its own correlation ID via `contextvars.ContextVar`. Set the ID when work begins, and always reset it with its token in `finally` so it never leaks to another request. Be careful not to trust arbitrary inbound ID text from untrusted callers.",
      glossary(
        ["correlation ID", "A unique identifier (e.g., `request_id`) attached to every log event belonging to one logical request or task."],
        ["ContextVar", "A standard library container (`contextvars.ContextVar`) that holds task-local and thread-local state safely across concurrent `asyncio` tasks."],
        ["LogRecord", "The object Python's `logging` module creates for each log call, passed through filters, handlers, and formatters."],
        ["QueueHandler", "A non-blocking handler that drops log records onto a queue so a background thread (`QueueListener`) handles slow disk or network I/O."],
        ["structlog", "A popular library that builds structured logs through a composable processor chain before rendering JSON."]
      )
    ], [
      h("What happens when you emit a log record"),
      steps(
        "Python calls `logger.isEnabledFor(level)` to check the effective level before allocating a `LogRecord`.",
        "However, Python still evaluates **function arguments** before calling `logger.debug(...)`! Deferred `%s` formatting skips string interpolation when disabled, but expensive computations still need an explicit `if logger.isEnabledFor(logging.DEBUG):` guard.",
        "Filters run to enrich or drop the record (for example attaching `request_id` from a `ContextVar`).",
        "The record is handed to each attached handler's formatter and written out. If `propagate` is `True`, the **same record** travels straight up to ancestor handlers — ancestor logger levels and logger filters are **not** re-applied as a new logging call."
      ),
      h("Choosing the right log level"),
      table(
        ["Level or stage", "Design choice"],
        ["`DEBUG`", "Opt-in diagnostic detail. Guard expensive calculations and avoid sensitive payloads."],
        ["`INFO`", "Stable operational milestones. Sample or aggregate very high-volume success paths."],
        ["`WARNING`", "Recoverable degradation with useful context, such as falling back to a default."],
        ["`ERROR` / `CRITICAL`", "An operation failed, or the process cannot safely continue. Emit once at the boundary that knows the outcome."],
        ["Handler and formatter", "Filter and enrich before encoding. Attach handlers once centrally to avoid duplicate propagated logs."]
      ),
      "Always capture task-local values on the **producing side** before sending a record to another thread. A `QueueListener` background thread runs in its own empty context and cannot read the producer's `ContextVar` values after the fact."
    ], [
      h("Correlated JSON logging across interleaved asyncio tasks"),
      py("05/events.py · JSON output and correlation under interleaved tasks", `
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
      output("Example JSON Lines output", `
{"time":"2026-12-28T14:00:00.123456+00:00","level":"INFO","event":"batch.accepted","request_id":"r-1","count":8}
{"time":"2026-12-28T14:00:00.123459+00:00","level":"INFO","event":"batch.accepted","request_id":"r-2","count":3}
`),
      h("Walkthrough"),
      steps(
        "Two tasks run concurrently inside `asyncio.TaskGroup()` and yield at `await asyncio.sleep(0)`. Because `request_id` is a `ContextVar`, `\"r-1\"` and `\"r-2\"` never overwrite each other.",
        "`token = request_id.set(key)` paired with `finally: request_id.reset(token)` guarantees the context restores cleanly even if an exception or cancellation occurs.",
        "`ContextFilter` stamps `record.request_id` while still on the producing task, and `EventJSON` serializes an explicit **allowlist** of fields with compact separators and `allow_nan=False` (strict RFC JSON).",
        "The script writes to an in-memory `io.StringIO()` stream so assertions can parse real JSON lines. In production, swap in your configured sink. It also deliberately omits traceback text — add separately reviewed exception fields if your incident policy needs them.",
        "Libraries like `structlog` offer a processor chain for binding context, normalizing values, and rendering JSON, but the exact same rule applies: capture task-local context before handing records off to a worker thread."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Blocking the event loop with synchronous log I/O:** Writing directly to a slow disk or network socket inside an `async` handler stalls every task. A bounded `QueueHandler` decouples the loop, but you must define a saturation policy (drop oldest? block?), track queue age/drops, and **never** log queue overflow back into the same full queue.",
        "**Losing `ContextVar` values in a `QueueListener`:** Attach `ContextFilter` to the *logger* or `QueueHandler` on the producing side, not to the listener's downstream handler running on a different thread.",
        "**Duplicate log lines:** Attaching handlers to both a child logger and the root logger (with `propagate = True`) logs every event multiple times. Configure handlers centrally and avoid logging *and* re-raising the same error at every layer.",
        "**Leaking secrets in free-form strings:** Passwords and API tokens sneak into URLs, exception text, and ad-hoc messages even when structured fields are filtered. Keep event names controlled and test rendered log bytes.",
        "**High-cardinality metric labels:** Never turn `request_id` into a Prometheus/metric label — unique IDs per request cause unbounded memory growth in metric backends. Keep IDs in logs and traces."
      )
    ], [
      takeaway(
        "Emit structured events with stable names and an allowlisted JSON schema — both humans and automated queries rely on consistent field meanings.",
        "Use `contextvars.ContextVar` with `set()` / `reset(token)` in `finally` to correlate concurrent async tasks without mixing up requests.",
        "Capture task-local context *before* enqueueing records to a `QueueListener` thread, because background threads cannot see the producer's `ContextVar`.",
        "Guard expensive `DEBUG` arguments explicitly, configure handlers centrally to prevent duplicate counts, and keep secrets and high-cardinality IDs out of the wrong channels."
      ),
      ask("After adding a logging QueueHandler and QueueListener, every log record suddenly shows a blank request_id. Why?",
        "The `ContextFilter` is likely attached downstream on the `QueueListener` handler, which runs on a separate background thread where the producer's `ContextVar` does not exist. Attach the filter on the producing side (on the logger or `QueueHandler`) so `request_id` is stamped onto the `LogRecord` *before* enqueueing. Test with two overlapping async tasks and inspect the drained JSON output."),
      ask("A single failed request shows up three times in incident counts. How do you isolate the cause?",
        "First check whether multiple handlers receive the same propagated record (e.g., handlers attached to both a child logger and root while `propagate = True`). Second, check whether several call layers each log the error and re-raise it. Assign one clear owner to emit the final failure event, use distinct event names for retry attempts, and configure handlers centrally.")
    ], [
      ex(1, "Spot the wasted DEBUG computation", "Easy",
        [
          "Suppose `logger` is configured at `INFO` level and your code runs:",
          py("Unguarded DEBUG call", `
logger.debug("payload=%s", json.dumps(huge_dict))
`),
          "Does Python skip calling `json.dumps(huge_dict)`? Fix it."
        ],
        "Does Python evaluate function arguments before entering `logger.debug`?",
        [
          "No! Python always evaluates arguments *before* calling a function, so `json.dumps(huge_dict)` executes and allocates a huge string only for `logger.debug` to throw it away.",
          py("Guard expensive DEBUG work", `
if logger.isEnabledFor(logging.DEBUG):
    logger.debug("payload=%s", json.dumps(huge_dict))
`),
          "Deferred `%s` formatting only avoids string *interpolation*, not expensive helper calls."
        ]
      ),
      ex(2, "Add a sanitized duration field to EventJSON", "Medium",
        [
          "Extend `EventJSON.format` in `05/events.py` to include `\"duration_ms\"` (defaulting to `None` if absent) and explain what happens if a caller accidentally passes `extra={\"duration_ms\": float(\"nan\")}`."
        ],
        "Look at `allow_nan=False` in `json.dumps(...)`.",
        [
          py("Adding duration_ms to the allowlist", `
payload = {
    "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
    "level": record.levelname,
    "event": record.getMessage(),
    "request_id": getattr(record, "request_id", "-"),
    "count": getattr(record, "count", 0),
    "duration_ms": getattr(record, "duration_ms", None),
}
return json.dumps(payload, separators=(",", ":"), allow_nan=False)
`),
          "Because `allow_nan=False` is set, passing `float(\"nan\")` raises `ValueError: Out of range float values are not JSON compliant`, stopping invalid non-standard JSON from breaking downstream log parsers. Validate/clamp numeric fields before logging."
        ]
      ),
      ex(3, "Prevent ContextVar leaks with token reset", "Challenging",
        [
          "A developer writes `request_id.set(key)` in `process()` and resets it with `request_id.set(\"-\")` instead of `token = request_id.set(key)` and `request_id.reset(token)`. Give a concrete nested-call scenario where `set(\"-\")` corrupts the caller's context, and explain how `reset(token)` fixes it."
        ],
        "Imagine an outer request `\"r-outer\"` temporarily calling a helper that handles sub-operation `\"r-sub\"`.",
        [
          "If outer task `\"r-outer\"` calls a helper that sets `request_id` to `\"r-sub\"` and finishes with `request_id.set(\"-\")`, the outer task loses its ID — all subsequent logs from the outer task falsely show `\"-\"` instead of `\"r-outer\"`.",
          "`token = request_id.set(\"r-sub\")` captures the *previous* state, and `request_id.reset(token)` inside `finally` restores `\"r-outer\"` cleanly even if an exception or `CancelledError` interrupts the helper."
        ]
      )
    ], [
      quiz(
        mcq(
          "Why must `ContextFilter` run on the producing task rather than inside a `QueueListener` background thread?",
          [
            "`QueueListener` strips `record.levelname` automatically",
            "`logging.Filter` raises `RuntimeError` outside the main thread",
            "The listener thread has a different context and cannot reconstruct the producer's `ContextVar` values",
            "`json.dumps` cannot serialize strings created in a worker thread"
          ],
          2,
          "`ContextVar` values are bound to the task/thread executing the work. A background `QueueListener` thread has no access to the producer's task context, so `request_id` must be attached to the `LogRecord` before enqueueing."
        ),
        mcq(
          "A child logger has level `INFO` and `propagate = True`. It sends a record up to the root logger, whose level is `ERROR`. What happens at the root logger's handler?",
          [
            "The root logger's handlers still emit the `INFO` record because ancestor logger levels are not re-applied during propagation",
            "The root logger silently drops the record because `INFO < ERROR`",
            "Python converts the record's level to `ERROR` automatically",
            "Python raises `ValueError` for mismatched levels"
          ],
          0,
          "When a record propagates, it goes straight to ancestor **handlers** without re-running ancestor logger level checks or logger-level filters."
        ),
        mcq(
          "In `05/events.py`, why does `EventJSON` explicitly build a `payload` dict instead of calling `json.dumps(record.__dict__)`?",
          [
            "Because `record.__dict__` is encrypted in Python 3.13",
            "Because projecting an explicit allowlist keeps field schemas stable and avoids accidentally leaking internal attributes or tracebacks",
            "Because `json.dumps` only accepts dicts with five or fewer keys",
            "Because `record.__dict__` omits `levelname`"
          ],
          1,
          "An allowlist preserves a stable contract across releases and prevents unexpected or sensitive attributes (like full tracebacks or arbitrary locals) from slipping into logs."
        ),
        mcq(
          "Why should you avoid putting `request_id` into a Prometheus-style metric label?",
          [
            "Metric labels cannot contain hyphens like `r-1`",
            "`ContextVar` forbids reading IDs outside a formatter",
            "JSON loggers refuse to emit fields used in metrics",
            "Every unique request creates a new label series, causing unbounded cardinality growth"
          ],
          3,
          "Metrics aggregate across bounded dimensions (status code, route, region). Unbounded values like `request_id` belong in logs and traces, not metric labels."
        )
      )
    ]),

    // =========================================================================
    // 6. Exception handling
    // =========================================================================
    lesson([
      "A good exception hierarchy is a **decision guide for recovery**, not just a list of error messages. A malformed input record will still be malformed if you sleep and try again. A brief network blip may justify a retry. A timeout *after* sending a write leaves you unsure whether the database saved the change or not. Model those cases as distinct exception classes *before* writing a single retry loop.",
      "Translate low-level errors at the **boundary where you know their business meaning**. A raw `TimeoutError` alone cannot tell your caller whether a retry is safe. Wrap it in a domain exception using `raise DomainError(...) from exc` so you attach a stable category while preserving the original traceback.",
      glossary(
        ["__cause__", "Explicit exception link set by `raise NewError() from original`, telling readers and tools what directly caused the new error."],
        ["__context__", "Implicit exception link Python attaches automatically whenever you raise a new exception while already handling another one."],
        ["ExceptionGroup", "A built-in container (Python 3.11+) that holds a tree of independent exceptions, such as multiple failures across a batch or `TaskGroup`."],
        ["except*", "Syntax for catching matching leaf exceptions out of an `ExceptionGroup` while leaving unmatched exceptions to propagate."],
        ["idempotency key", "A unique operation ID that lets a server recognize a retried request and avoid executing the same write twice."]
      )
    ], [
      h("Exception chaining & CPython 3.13 internals"),
      list(
        "**Explicit chaining (`raise B from A`):** Records `A` on `B.__cause__` and clearly communicates error translation.",
        "**Implicit chaining (`__context__`):** Raising a new error inside an `except` block automatically saves the active error on `__context__`.",
        "**Suppressing display (`raise B from None`):** Hides implicit context in default tracebacks (useful for keeping secrets out of startup messages), though it does not guarantee original data is impossible to inspect.",
        "**Bare `raise`:** Re-raises the active exception while preserving its original traceback.",
        "**Zero-cost table lookup (CPython 3.13):** CPython stores exception tables alongside bytecode, so *entering* a `try` block is cheap. Actually raising and storing exception objects allocates tracebacks and holds references to stack frames — avoid stuffing live exception objects into unbounded queues."
      ),
      h("Mapping failure classes to recovery actions"),
      table(
        ["Failure class", "Action", "Guardrail"],
        ["Rejected input", "Return a validation result or quarantine the record", "Do not retry deterministic invalid data."],
        ["Transient read failure", "Retry within an end-to-end budget", "Cap attempts and total time, add jitter, and honor upstream limits."],
        ["Write outcome unknown", "Check persisted status or replay with a stable idempotency key", "Avoid a blind second write."],
        ["Invariant violation", "Fail fast and alert the responsible owner", "Preserve cause and revision without exposing sensitive data."]
      ),
      h("How ExceptionGroup and except* behave"),
      "`ExceptionGroup` preserves a tree of independent failures. An `except*` clause selects matching leaves while keeping the subgroup structure intact. **Multiple** `except*` blocks can execute for one group, and any unmatched branches keep propagating upward. Python forbids mixing ordinary `except` and `except*` on the same `try` statement."
    ], [
      h("Partitioning batch failures with ExceptionGroup and except*"),
      py("06/failures.py · translate individual errors and partition a batch", `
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
      output("Expected output", `
[11] [12]
`),
      h("Walkthrough"),
      steps(
        "`decode()` translates raw `ValueError` into `Rejected(record_id) from cause` (deterministic bad data) and treats `None` (simulating an unavailable read) as `RetryableRead(record_id)`.",
        "`inspect_batch()` collects every record failure instead of stopping at the first bad row, raising an `ExceptionGroup(\"batch incomplete\", failures)` if any row failed.",
        "Both `except* Rejected` **and** `except* RetryableRead` run for that single `ExceptionGroup`, cleanly routing record `11` into `invalid` and record `12` into `retry`.",
        "`ids()` walks nested `BaseExceptionGroup` trees recursively so it still works when groups contain subgroups.",
        "In production, persist per-record outcomes before advancing a checkpoint. Remember also that in an `asyncio.TaskGroup`, one failure can cancel sibling tasks before they finish — so not seeing a record in an exception group does **not** prove it succeeded."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Blanket `except Exception:` everywhere:** Catching broad `Exception` at every layer turns real bugs (like `TypeError` or `KeyError`) into infinite retries or silent data loss. Only catch specific recoverable exceptions at boundaries.",
        "**Swallowing `CancelledError`:** In `asyncio`, `CancelledError` inherits from `BaseException` (not `Exception`). Always run cleanup in `finally` and let cancellation propagate unless you have an explicit supervision contract.",
        "**Retry amplification:** Three stacked layers that each retry 3 times produce up to `3 × 3 × 3 = 27` downstream calls during an outage. Elect **one retry owner** and cap the total end-to-end time budget (including backoff and pool waits).",
        "**Letting logging errors replace the real failure:** If your `except` block crashes while formatting a log line, the logging error masks the original exception.",
        "**Retaining live exceptions in memory:** Storing full `Exception` objects in history lists pins stack frames and huge request buffers in memory."
      )
    ], [
      takeaway(
        "Design exception hierarchies around **recovery decisions** (reject vs retry vs reconcile vs fail fast), not just message formatting.",
        "Translate low-level errors at domain boundaries using `raise DomainError(...) from cause` to keep original tracebacks intact.",
        "Use `ExceptionGroup` and `except*` to partition independent failures in batches — remember multiple `except*` blocks can run for one group.",
        "Elect a single retry owner with a bounded time budget, jitter, and idempotency keys for uncertain writes."
      ),
      ask("Two validation errors and one storage timeout happen inside the same batch. Should you replay the whole batch?",
        "No — partition the failures by record and check commit state. Quarantine the invalid records (retrying them won't fix bad data), reconcile the uncertain write, and retry only eligible transient failures. Only replay the whole batch if the storage transaction guaranteed an atomic rollback and you are using the same idempotency policy."),
      ask("Why does memory keep climbing after your service starts keeping a diagnostic history of recent exceptions?",
        "Each live exception holds a traceback referencing stack frames, which in turn keep local variables and large request buffers alive in memory. Store bounded, sanitized summaries or pre-formatted traceback text without locals, and verify with a test that request payloads become garbage-collectible after a failure.")
    ], [
      ex(1, "Chain vs suppress exception context", "Easy",
        [
          "In `decode()` from `06/failures.py`, replace `raise Rejected(record_id) from cause` mentally with (a) `raise Rejected(record_id)` and (b) `raise Rejected(record_id) from None`. Explain what Python sets on `__cause__` and `__context__` in all three versions."
        ],
        "Recall the difference between explicit `__cause__` and implicit `__context__`.",
        [
          list(
            "**`from cause`:** Sets `__cause__ = cause` and `__context__ = cause`. Tracebacks print: *'The above exception was the direct cause of the following exception'*.",
            "**Plain `raise Rejected(record_id)`:** Leaves `__cause__ = None` and sets `__context__ = cause`. Tracebacks print: *'During handling of the above exception, another exception occurred'*.",
            "**`from None`:** Leaves `__cause__ = None`, still attaches `__context__ = cause`, and sets `__suppress_context__ = True` so default tracebacks hide `cause`."
          )
        ]
      ),
      ex(2, "Add a non-retryable fatal leaf", "Medium",
        [
          "Suppose `inspect_batch([(10, b\"15\"), (11, b\"-1\"), (13, b\"boom\")])` runs, where record `13` triggers a `KeyError` (an unexpected bug, not a `BatchError`). Trace what happens inside `inspect_batch` and why that behavior is desirable."
        ],
        "Look at the `except` clause inside `inspect_batch`.",
        [
          "`inspect_batch` only catches `BatchError` (`Rejected` and `RetryableRead`). A `KeyError` is a programming defect, so it immediately bypasses the collector loop and propagates loudly instead of being bundled into a retryable batch failure.",
          "Catching only known domain errors prevents bugs from being masked as retries."
        ]
      ),
      ex(3, "Calculate retry amplification and fix ownership", "Challenging",
        [
          "An HTTP handler retries up to 3 times on 503. It calls a service client that retries up to 3 times on `TimeoutError`, which calls a database wrapper that retries up to 3 times. How many total database attempts can a single failing user request trigger? Propose the clean production architecture."
        ],
        "Multiply attempts across all three layers (including the initial attempt if counting total tries, or 3 attempts per layer).",
        [
          "With 3 total attempts per layer, one failing user request triggers up to `3 × 3 × 3 = 27` database attempts — hammering an already struggling database (retry storm).",
          "Fix it by electing **one retry owner** (typically the outermost boundary that understands idempotency and the user's deadline). Inner layers should translate errors cleanly and fail fast so the single owner enforces one capped attempt count, total end-to-end deadline, and exponential backoff with jitter."
        ]
      )
    ], [
      quiz(
        mcq(
          "What happens when you handle an `ExceptionGroup` containing one `Rejected` and one `RetryableRead` using two `except*` blocks?",
          [
            "Only the first matching `except*` block runs, and the other exception is discarded",
            "Both matching `except*` blocks execute, each receiving a subgroup containing only its matching leaves",
            "Python raises a `SyntaxError` because only one `except*` clause is allowed per `try`",
            "The two exceptions are merged into a single `ValueError`"
          ],
          1,
          "Unlike traditional `except` (at most one branch), multiple `except*` clauses can execute for the same `ExceptionGroup`, partitioning matching leaves while propagating any unmatched remainder."
        ),
        mcq(
          "Why does CPython 3.13 still warn against keeping raised exception objects in a long-lived in-memory ring buffer?",
          [
            "Exception objects disable the GIL while stored in a list",
            "Raising an exception is forbidden inside `asyncio` tasks",
            "CPython's exception tables prevent garbage collection of `ExceptionGroup`",
            "Tracebacks attached to exceptions can retain references to stack frames and large local request buffers"
          ],
          3,
          "While entering a `try` block is cheap in CPython 3.13, *raised* exceptions carry traceback frames that keep local variables alive until the exception is dropped. Store sanitized summaries instead."
        ),
        mcq(
          "A write request times out after bytes were already sent to the payment service. What is the safest recovery rule?",
          [
            "Assume the write failed and blindly send a brand-new POST immediately",
            "Check persisted status or replay using the exact same idempotency key",
            "Catch `TimeoutError` and silently return `200 OK`",
            "Suppress the error with `from None` so monitoring ignores it"
          ],
          1,
          "A timeout after submission leaves the outcome *unknown*. Blindly retrying without checking status or sending a stable idempotency key risks double-charging or duplicating writes."
        ),
        mcq(
          "Which statement about `asyncio.CancelledError` is true in Python 3.13?",
          [
            "It inherits from `BaseException`, so `except Exception:` will not catch it",
            "It inherits from `ValueError` and should be retried with jitter",
            "It is only raised inside `ExceptionGroup`",
            "It stops `finally` blocks from running"
          ],
          0,
          "`CancelledError` subclasses `BaseException`, not `Exception`. Cleanup inside `finally` still runs, and you should normally let cancellation propagate rather than swallowing it."
        )
      )
    ]),

    // =========================================================================
    // 7. Configuration management
    // =========================================================================
    lesson([
      "Configuration cleanly separates **what changes between deployments** (worker counts, timeouts, endpoints) from **code that should stay identical everywhere**. Parse raw configuration text **once** at startup (the composition root), validate every field and cross-field rule, and hand a typed, immutable snapshot to the rest of your service. If settings are invalid, refuse to boot *before* opening a port or starting workers.",
      "Keep ordinary configuration separate from **secrets**. Credentials may arrive via environment variables, mounted files, or a secret manager, each with its own rotation and exposure rules. Types like `SecretStr` mask values in accidental `repr()`/`print()` output, but remember: masking is a display safeguard, **not** access control.",
      glossary(
        ["composition root", "The single startup entry point where configuration is parsed and dependencies are wired together before serving traffic."],
        ["pydantic-settings", "The companion library to Pydantic v2 providing `BaseSettings` for loading and validating config from env vars, dotenv files, and secrets directories."],
        ["SecretStr", "A Pydantic string type that displays as `'**********'` in `repr()` and logs unless you explicitly call `.get_secret_value()`."],
        ["dotenv", "A local `.env` text file holding key/value pairs for convenient development — typically disabled in production containers."],
        ["frozen=True", "Makes the settings snapshot immutable after startup so random modules cannot mutate shared config mid-flight."]
      )
    ], [
      h("Why raw os.environ reads cause subtle bugs"),
      "On ordinary platforms, `os.environ` stores every value as a plain string. Calling `bool(os.environ.get(\"DEBUG\", False))` on `DEBUG=false` evaluates to **`True`** because `\"false\"` is a non-empty string! Reading env vars at module import time also bakes values in permanently, making tests and reloads order-dependent. Always parse through an explicit schema inside a loader function.",
      h("Typical pydantic-settings source priority (highest to lowest)"),
      table(
        ["Typical pydantic-settings source", "Default priority without CLI or custom sources"],
        ["Constructor values", "Highest of these sources. Handy for explicit composition and unit tests."],
        ["Process environment", "Overrides dotenv files, file secrets, and defaults."],
        ["Configured dotenv", "Development convenience. Disable (`env_file=None`) when deployment must ignore local files."],
        ["Configured secrets directory", "Mounted files supply values when higher-priority sources do not override them."],
        ["Model defaults", "Use only for safe fallbacks. Missing required secrets should fail startup."]
      ),
      "In Pydantic v2, `BaseSettings` lives in the separate `pydantic-settings` package. Environment sources parse complex fields (such as lists/dicts) from JSON strings, then validate field bounds and cross-field rules. Adding `env_prefix=\"BATCH_\"` prevents collisions with unrelated apps, though note a prefix alone does **not** guarantee unknown environment variables are rejected."
    ], [
      h("Validating a complete startup snapshot safely"),
      py("07/settings_probe.py · validate a complete snapshot before startup", `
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
      output("Expected output", `
{'workers': 3, 'connections': 4, 'timeout_s': 3.0}
invalid startup settings: [((), 'value_error')]
`),
      h("Walkthrough"),
      steps(
        "Requires Pydantic v2 and `pydantic-settings`. Inside `__main__`, `patch.dict(..., clear=True)` isolates the test environment without modifying anything outside the process.",
        "`env_prefix=\"BATCH_\"` maps `BATCH_WORKERS`, `BATCH_CONNECTIONS`, and `BATCH_TOKEN`. `env_file=None` guarantees a stray local `.env` cannot alter production.",
        "`@model_validator(mode=\"after\")` checks **cross-field** rules — here requiring at least one dedicated connection per worker (a multiplexed service may pick a different rule) and rejecting whitespace-only tokens.",
        "`load()` catches `ValidationError`, strips input values and contexts with `include_input=False, include_context=False`, and raises `RuntimeError(...) from None` so `test-only-value` never leaks into startup logs."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Assuming `hide_input_in_errors=True` is bulletproof:** It masks displayed input text, but structured error dicts (`exc.errors()`), `context`, or custom `ValueError` messages can still embed a dict of every setting including secrets! Always build an explicit safe projection (just `loc` and `type`) and assert against the rendered log text.",
        "**Expecting live secret rotation automatically:** Updating a mounted file or env var does **not** update an already-built `Settings` object or HTTP client. To rotate safely: validate a full new snapshot, build and probe new clients, atomically swap the active generation, and drain old clients before revoking.",
        "**Falling back to empty strings for missing credentials:** Defaulting a missing prod token to `\"\"` lets a broken pod pass readiness and fail every real user request later. Fail fast at startup.",
        "**Converting env strings with `bool()` directly:** `bool(\"false\")` is `True`. Always parse booleans via a schema like `BaseSettings`."
      )
    ], [
      takeaway(
        "Parse and validate configuration **once** at the composition root into an immutable (`frozen=True`) typed snapshot — fail fast before serving traffic.",
        "Know `pydantic-settings` source priority: constructor arguments > process env > dotenv > secrets directory > defaults.",
        "Cross-field invariants belong in `@model_validator(mode=\"after\")` so impossible combinations (like `workers > connections`) are rejected together.",
        "Mask secrets *and* strip `include_input`/`include_context` on `ValidationError` so credentials never leak into crash logs."
      ),
      ask("A mounted credential file was rotated, yet authentication still sends the old token. What do you inspect?",
        "Check whether a higher-priority source (an environment variable or constructor argument) is overriding the mounted file, check *when* `Settings()` was constructed, and check whether the HTTP/DB client copied the token string at startup. Report only source identity and config generation — never print the credential value while debugging."),
      ask("Should a missing production API token fall back to an empty string so the Kubernetes pod stays healthy?",
        "No. Reject the invalid configuration *before* passing readiness. While a temporary downstream outage might warrant a degraded mode, a missing required credential is a deployment defect that should be immediately visible rather than accepting requests the service cannot fulfill.")
    ], [
      ex(1, "Predict bool() on an env var", "Easy",
        [
          "A script contains `ENABLE_CACHE = bool(os.environ.get(\"BATCH_CACHE\", False))`. The operator sets `BATCH_CACHE=false` in production. What is `ENABLE_CACHE`, and how does `BaseSettings` fix it?"
        ],
        "Is `\"false\"` an empty string?",
        [
          "`ENABLE_CACHE` becomes **`True`** because `os.environ.get` returns the non-empty string `\"false\"`, and any non-empty string is truthy in Python.",
          "Declaring `cache: bool = False` on a `pydantic-settings` `BaseSettings` model parses `\"false\"`, `\"0\"`, `\"no\"`, and `\"off\"` explicitly to `False`, and rejects garbage like `\"maybe\"` with a `ValidationError`."
        ]
      ),
      ex(2, "Trace source precedence", "Medium",
        [
          "In a `BaseSettings` class with `env_prefix=\"BATCH_\"`, `secrets_dir=\"/run/secrets\"`, and `workers: int = 2`: the secret file says `6`, the environment has `BATCH_WORKERS=4`, and a unit test calls `Settings(workers=1)`. What value does `workers` get, and what happens if `BATCH_WORKERS` is unset?"
        ],
        "Check the source priority table: constructor > process env > dotenv > secrets dir > defaults.",
        [
          list(
            "When all three are set, constructor value wins: **`workers == 1`**.",
            "With no constructor arg and `BATCH_WORKERS=4`, process env wins over the secret file: **`workers == 4`**.",
            "With no constructor arg and `BATCH_WORKERS` unset, the secrets directory file wins over the default: **`workers == 6`**."
          )
        ]
      ),
      ex(3, "Prove no secret leaks in custom error output", "Challenging",
        [
          "Someone writes `@model_validator` in `Settings` that does `raise ValueError(f\"bad token {self.token.get_secret_value()}\")`. Even though `hide_input_in_errors=True` is set, does `load()` protect that secret? Explain why and fix the validator."
        ],
        "Does `exc.errors(include_input=False)` redact arbitrary strings placed inside a `ValueError` message?",
        [
          "`load()` only prints `item[\"loc\"]` and `item[\"type\"]`, so *`load()`* stays safe — **however**, any caller or logger that prints `str(exc)` or `item[\"msg\"]` **will** leak the secret because `hide_input_in_errors=True` does not redact custom exception text!",
          "Fix the validator to never interpolate secret values into exception messages: `raise ValueError(\"blank credential\")`."
        ]
      )
    ], [
      quiz(
        mcq(
          "In `pydantic-settings` with default precedence (no CLI/custom sources), which source wins over all others?",
          [
            "Configured secrets directory",
            "Process environment variables",
            "Constructor keyword arguments passed to `Settings(...)`",
            "Model field defaults"
          ],
          2,
          "Default precedence from highest to lowest is: constructor arguments > process environment > dotenv file > secrets directory > field defaults."
        ),
        mcq(
          "Why does `load()` in `07/settings_probe.py` pass `include_input=False, include_context=False` to `exc.errors()`?",
          [
            "Because `ValidationError` cannot format integers otherwise",
            "To guarantee raw environment values (including secrets) are not dumped into startup error logs",
            "Because `frozen=True` forbids reading `exc.errors()` with input",
            "To speed up `SecretStr` hashing"
          ],
          1,
          "Structured validation errors can embed input dictionaries or validator context containing credentials. Explicitly excluding both and projecting only `(loc, type)` keeps startup crash logs safe."
        ),
        mcq(
          "In `Settings`, why is `workers <= connections` checked in `@model_validator(mode=\"after\")` instead of on `Field(le=...)`?",
          [
            "Because `Field` constraints only validate one field at a time, whereas capacity depends on comparing two validated fields together",
            "Because `Field` does not support integers greater than 10",
            "Because `pydantic-settings` ignores `Field` on environment variables",
            "Because `@model_validator` runs before reading `os.environ`"
          ],
          0,
          "Cross-field invariants require access to multiple already-validated fields on `self`, which is exactly what `@model_validator(mode=\"after\")` provides."
        ),
        mcq(
          "A secret file mounted in `/run/secrets/batch_token` is rotated while your service is running. What happens inside an existing `Settings` instance?",
          [
            "Pydantic automatically re-reads the file on the next attribute access",
            "`os.environ` updates the `SecretStr` in place",
            "Python restarts the process automatically",
            "Nothing changes — you must deliberately validate a new snapshot, build/test replacement clients, swap atomically, and drain old ones"
          ],
          3,
          "A `Settings` object is an immutable snapshot created at startup. Live rotation requires explicit reload orchestration with validation and graceful draining."
        )
      )
    ]),

    // =========================================================================
    // 8. Pydantic
    // =========================================================================
    lesson([
      "A **validation boundary** converts untrusted incoming bytes (JSON from an HTTP body, a Kafka message, a webhook) into trusted Python values that obey an explicit contract. Decide up front whether each field should **normalize** (e.g., trim spaces), **coerce** (turn `\"3\"` into `3`), or **reject** strictly. Treat input models and output models as separate contracts — what you serialize back onto the wire is part of your public API.",
      "When a stream carries several event types, route them deterministically using a **discriminated union** (`Field(discriminator=\"kind\")`). Think of it like sorting mail by a bold colored stamp on the envelope: instead of opening every envelope and guessing which form it matches, the validator jumps straight to the matching schema and produces crisp, focused errors when that branch fails.",
      glossary(
        ["core schema", "Pydantic v2's compiled validation/serialization recipe generated from type hints and validators, executed largely in Rust by `pydantic-core`."],
        ["TypeAdapter", "A reusable object for validating and serializing standalone types (like unions or lists) without wrapping them in a dummy `BaseModel`."],
        ["discriminator", "A constant field (such as `kind: Literal[\"created\"]`) that tells Pydantic which union branch to validate directly."],
        ["strict=True", "Disables loose type coercion so inputs like `\"3\"` fail instead of silently becoming `3`."],
        ["extra='forbid'", "Rejects any unexpected JSON keys not declared on the model."]
      )
    ], [
      h("How Pydantic v2 executes validation"),
      "Pydantic v2 compiles your Python annotations, `Field` rules, and validators into a **core schema**. The Rust-backed `pydantic-core` engine handles most validation and serialization at high speed, only calling back into Python for custom `@field_validator` or `@model_validator` hooks. Creating a `TypeAdapter` once at module level keeps schema compilation completely off the hot per-message path.",
      h("Key Pydantic v2 knobs and their effects"),
      table(
        ["Decision", "Effect"],
        ["`@field_validator(..., mode=\"before\")`", "Sees raw unvalidated input. Narrow unknown types before transforming; never mutate shared input across union attempts."],
        ["`@field_validator(..., mode=\"after\")`", "Receives the already-typed field value. Best for normalization (like `.strip()`) and local invariants."],
        ["`@model_validator(mode=\"after\")`", "Checks relationships after all fields are validated. Must return `self`."],
        ["`strict=True`", "Curbs coercion. Note JSON and Python modes differ for types like dates because JSON has no native date type."],
        ["`extra=\"forbid\"`", "Rejects unknown fields. Coordinate additive schema changes carefully across producers and consumers."],
        ["`model_dump` vs `model_dump_json`", "Produces a Python dict or JSON `str`. `TypeAdapter.dump_json()` returns UTF-8 `bytes`."]
      ),
      "Serialization is a **second contract**: Python-mode dumps can contain non-JSON values like `datetime` or `UUID`. Be explicit about outbound fields, aliases, and omission rules. Also remember that a round-trip (`decode(dump(event)) == event`) checks representation consistency — not whether the underlying business event actually happened."
    ], [
      h("Discriminated union with strict JSON validation"),
      py("08/events_v2.py · discriminate, validate and serialize two event types", String.raw`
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
      output("Expected output", `
{"event_id":"e7","kind":"created","count":3}
int_type
value_error
union_tag_invalid
`),
      h("Walkthrough"),
      steps(
        "`Envelope` defines shared strictness (`strict=True`, `extra=\"forbid\"`, `frozen=True`) and trims `event_id` in an `after` validator (after Pydantic already confirmed it is a `str`).",
        "`Event` attaches `Field(discriminator=\"kind\")` so `adapter` selects `Created` or `Changed` directly from the `kind` tag.",
        "`decode()` guards against oversized payloads (`65_536` bytes — in production also enforce this *before* buffering a network stream!).",
        "The valid message normalizes `\" e7 \"` to `\"e7\"`, round-trips through `adapter.dump_json(event)`, and prints compact JSON.",
        "The three bad messages produce three crisp error types: `int_type` (`\"3\"` rejected under `strict=True`), `value_error` (`previous == current`), and `union_tag_invalid` (`\"removed\"` is not a known discriminator)."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Using `model_construct` carelessly:** `model_construct()` skips validation entirely. Use it only with a proven trusted-data invariant and benchmark evidence. Likewise, `model_copy(update=...)` trusts replacement values without re-validating them.",
        "**Assuming `frozen=True` means deeply immutable:** A frozen model blocks re-assigning its top-level attributes, but a mutable child (like a `list` or `dict`) inside it can still be mutated.",
        "**Creating `TypeAdapter` inside the request loop:** Building a schema per record throws away Pydantic v2's Rust speed. Always instantiate `TypeAdapter` once at module or service startup.",
        "**Blindly turning on `extra=\"forbid\"` during rolling upgrades:** If a producer starts sending a new optional field before consumers upgrade, strict consumers will drop every message. Roll out compatible consumers first or version your schema.",
        "**Slow Python wrap validators:** Heavy Python hooks and repeated JSON parse/dump hops dominate CPU on small schemas. Benchmark valid, invalid, and oversized payloads separately."
      )
    ], [
      takeaway(
        "Use `TypeAdapter` created once at startup to validate and serialize unions or standalone types without paying schema-build cost per message.",
        "Add a `Field(discriminator=\"kind\")` on unions for deterministic routing and focused error types (`union_tag_invalid`).",
        "`strict=True` prevents silent coercion (like `\"3\"` becoming `3`), and `extra=\"forbid\"` requires coordinated schema rollouts.",
        "Avoid `model_construct()` and `model_copy(update=...)` on untrusted data because both skip validation."
      ),
      ask("A producer adds a new optional field, and your strict consumer immediately starts rejecting every message. How should the rollout have been sequenced?",
        "Decide your additive-field policy up front. Either deploy a consumer that ignores/accepts the new field *before* turning on the producer, or publish a versioned schema and route messages by version. Monitor rejection counts per schema and keep a replay/dead-letter path for rejected records."),
      ask("Can you swap validation for model_construct() to double throughput?",
        "Not without proof and a clear trust boundary. First benchmark your actual schema across valid, invalid, and large payloads; reuse `TypeAdapter` instances and eliminate redundant JSON decoding/encoding. Use `model_construct()` *only* for data already proven valid at an earlier trusted boundary, backed by tests that guard that assumption.")
    ], [
      ex(1, "Predict strict vs default coercion", "Easy",
        [
          "In `08/events_v2.py`, why did `b'{\"kind\":\"created\",\"event_id\":\"e1\",\"count\":\"3\"}'` fail with `int_type`? What would happen if you removed `strict=True` from both `ConfigDict` and `validate_json`?"
        ],
        "Compare Pydantic's strict mode with its default lax coercion mode.",
        [
          "With `strict=True`, `\"3\"` is a JSON string, not an integer, so Pydantic raises `int_type` immediately.",
          "Without `strict=True`, Pydantic's default lax mode **coerces** `\"3\"` into the integer `3` and accepts the event."
        ]
      ),
      ex(2, "Check an unknown field and a before-validator trap", "Medium",
        [
          "Predict the error `type` when `decode()` receives `b'{\"kind\":\"created\",\"event_id\":\"e1\",\"count\":3,\"note\":\"hi\"}'`."
        ],
        "Check `extra=\"forbid\"` in `Envelope.model_config`.",
        [
          "It fails with `ValidationError` and error type **`extra_forbidden`** because `note` is not declared on `Created` or `Envelope` and `extra=\"forbid\"` is enabled."
        ]
      ),
      ex(3, "Spot the validation bypass in model_copy", "Challenging",
        [
          "A colleague receives a valid `Changed(event_id=\"e2\", previous=1, current=5)` and calls `event.model_copy(update={\"current\": 1})` to create an updated event. Does Pydantic reject `previous == current`? Explain what happens and how to safely produce a validated updated event."
        ],
        "Does `model_copy(update=...)` run `@model_validator`?",
        [
          "No! `model_copy(update=...)` **bypasses all validation**, so it silently creates an invalid `Changed(event_id=\"e2\", previous=1, current=1)` violating the `different` invariant.",
          py("Re-validate updated data safely", `
updated = Changed.model_validate({**event.model_dump(), "current": 1}, strict=True)
`),
          "Re-validating the newly assembled dict enforces field rules and `@model_validator` invariants."
        ]
      )
    ], [
      quiz(
        mcq(
          "Why is `adapter = TypeAdapter(Event)` placed at module scope instead of inside `decode(data)`?",
          [
            "`TypeAdapter` cannot be instantiated inside a function",
            "Reusing it keeps core schema construction off the per-record hot path",
            "`TypeAdapter` caches validated events automatically between calls",
            "Module-level placement enables `strict=True` globally"
          ],
          1,
          "Pydantic v2 builds a compiled core schema when constructing `TypeAdapter`. Creating it once and reusing it avoids recompiling the schema on every incoming message."
        ),
        mcq(
          "In `08/events_v2.py`, why does `canonical_id` use the default `mode=\"after\"` instead of `mode=\"before\"`?",
          [
            "In `mode=\"after\"`, Pydantic has already verified `value` is a `str`, so calling `value.strip()` is safe without extra type-narrowing",
            "`mode=\"before\"` is forbidden on inherited base classes",
            "`mode=\"after\"` runs before JSON parsing",
            "`mode=\"before\"` cannot raise `ValueError`"
          ],
          0,
          "With `mode=\"after\"`, type validation has already run. Calling `.strip()` in `mode=\"before\"` on an unexpected `int` or `None` would crash with `AttributeError` instead of a clean validation failure."
        ),
        mcq(
          "What benefit does `Field(discriminator=\"kind\")` provide on `Created | Changed`?",
          [
            "It disables `extra=\"forbid\"` for union members",
            "It allows `\"3\"` to coerce into `3` even in strict mode",
            "It routes directly to the matching model branch instead of trying every union member, giving faster execution and focused errors like `union_tag_invalid`",
            "It automatically converts Python dicts into JSON bytes"
          ],
          2,
          "A discriminated union inspects the `kind` tag first, jumping straight to the right schema branch rather than attempting each branch in sequence."
        ),
        mcq(
          "Which statement about `frozen=True` on a Pydantic `BaseModel` is accurate?",
          [
            "It automatically validates `model_copy(update=...)` calls",
            "It makes `adapter.validate_json()` ignore payload size limits",
            "It rejects unknown JSON fields",
            "It prevents reassigning top-level fields on the model, though mutable child objects inside it can still change"
          ],
          3,
          "`frozen=True` stops attribute reassignment on the model instance itself, not mutation of nested mutable containers like lists or dicts."
        )
      )
    ]),

    // =========================================================================
    // 9. Pytest
    // =========================================================================
    lesson([
      "A trustworthy test suite makes **ownership and failure boundaries obvious**. Every test should control every input that affects its result. Share expensive setup only when you can guarantee clean state reset between tests. Parameterize input/output tables so when a test fails, pytest names the exact case that broke.",
      "Always test the **same installed wheel** your consumers receive. Keep fast pure-Python domain tests independent of the shell, and add a small number of marked integration tests that invoke the real CLI across a subprocess boundary to verify argument parsing, environment handling, and exit codes.",
      glossary(
        ["fixture", "A reusable setup/teardown function decorated with `@pytest.fixture` that pytest injects into tests by matching parameter names."],
        ["conftest.py", "A special pytest discovery file that shares fixtures across tests in its directory tree without needing explicit imports."],
        ["parametrize", "A decorator (`@pytest.mark.parametrize`) that runs one test function across multiple input cases as separate test items."],
        ["marker", "A tag (like `@pytest.mark.integration`) used to categorize and selectively run subsets of tests."],
        ["loop scope", "In `pytest-asyncio`, controls how long an async event loop lives relative to async fixtures and tests."]
      )
    ], [
      h("How pytest builds and cleans up fixtures"),
      steps(
        "Pytest collects test functions and resolves each fixture by parameter name into a dependency graph. Higher scopes, explicit fixture dependencies, and `autouse` determine setup order — definition order in the file does not.",
        "Each fixture value is cached for the duration of its scope and parameter set.",
        "A `yield` fixture runs code after `yield` as teardown. **Important:** if setup raises *before* reaching `yield`, code after `yield` never runs! Use context managers or `ExitStack` when acquiring multiple resources partially."
      ),
      h("Fixture scopes and isolation hazards"),
      table(
        ["Fixture scope", "Good use", "Isolation hazard"],
        ["`function`", "Fresh mutable data, temporary paths (`tmp_path`), per-test state", "Heavy startup cost multiplied across every test."],
        ["`class` / `module` / `package`", "Read-only data or shared infra with an explicit reset policy", "Accidental mutation makes test results depend on run order."],
        ["`session`", "Expensive immutable config or service bootstrap", "Parallel workers (e.g., xdist) each spin up their own session fixture."],
        ["async fixture loop scope", "Lifetime of the event loop owning an async resource", "A cached resource must never outlive its loop; align resource and loop scopes."]
      ),
      "Store shared local fixtures in the nearest `conftest.py` — **never import `conftest` directly**. Register every custom marker in `pyproject.toml` with `--strict-markers` so typos fail fast. In `pytest-asyncio` **strict mode**, mark async tests with `@pytest.mark.asyncio` and declare async fixtures with `@pytest_asyncio.fixture`. Synchronize async tests using real completion signals (`await queue.join()`), never arbitrary `sleep()` delays."
    ], [
      h("Step 1: Fixtures with Python 3.13 Queue.shutdown cleanup"),
      py("batchmeter/tests/conftest.py · private workspace and async queue", `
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
      h("Step 2: Table-driven unit, async, and CLI integration tests"),
      py("batchmeter/tests/test_counts.py · table-driven API and CLI contracts", `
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
      h("Step 3: Run pytest against the built wheel"),
      sh("Run in the shared project · dedicated test environment", `
uv venv --python 3.13 .test-env
uv pip install --python .test-env/bin/python dist/*.whl pytest pytest-asyncio
.test-env/bin/python -m pytest -q
.test-env/bin/python -m pytest -m integration -q
`),
      output("Expected output", `
........                                                                 [100%]
8 passed in 0.12s
.                                                                        [100%]
1 passed, 7 deselected in 0.08s
`),
      h("Walkthrough"),
      steps(
        "`counter_file` uses pytest's built-in `tmp_path` (function-scoped), so every test gets a fresh private directory.",
        "`counts` uses `@pytest_asyncio.fixture` (required under `asyncio_mode = \"strict\"`) and Python 3.13's `queue.shutdown(immediate=True)` in `finally` to guarantee clean teardown even if a test fails mid-way.",
        "`test_total` passes `iter(values)` (a single-use generator) to prove `total()` works on arbitrary iterables, not only lists. `ids=` gives readable test names like `test_invalid[boolean]`.",
        "`test_queue` bounds waiting with `asyncio.timeout(2)` and waits on the real completion signal `await counts.join()` instead of sleeping.",
        "`test_command` runs `[sys.executable, \"-I\", \"-m\", \"batchmeter.cli\", *args]` inside `tmp_path` — exercising the *installed* package from outside the checkout. Keep a separate smoke test for the generated console script too, and pin the test tool environment in CI."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Tautological serializer tests:** Using the exact same serializer to compute both `expected` and `actual` hides bugs in the serializer itself. Compare against independent hard-coded wire examples.",
        "**Mutating shared `@pytest.mark.parametrize` inputs:** Pytest passes parameter objects straight into tests without copying them. A mutable dict or list modified by one test can pollute another.",
        "**Silent empty test runs or marker typos:** With unregistered markers, `pytest -m integraton` happily collects zero tests! Enable `--strict-markers` and make CI fail when zero tests are collected.",
        "**Fixing flaky async tests with longer `sleep()` calls:** Longer sleeps only mask race conditions and slow down CI. Fix fixture loop lifetimes, cancellations, and wait on real events/joins instead."
      )
    ], [
      takeaway(
        "Use `function`-scoped fixtures by default; widen scope only for immutable data or infrastructure with a rock-solid reset strategy.",
        "In `pytest-asyncio` strict mode, pair `@pytest.mark.asyncio` with `@pytest_asyncio.fixture` and align resource lifetimes with event loop scope.",
        "Test against the **installed wheel** outside the source tree, using `pytest.raises(..., match=...)` and `ids=` for pinpoint failure reporting.",
        "Enable `--strict-markers` and `--strict-config` so marker typos fail immediately instead of silently skipping tests."
      ),
      ask("An async test passes when run alone, yet fails inside the full suite with Event loop is closed. What do you inspect?",
        "Trace *where* the async client or queue was constructed and *which* event loop owned it. A broader-scoped fixture (`module` or `session`) is likely caching a resource bound to an earlier test's closed function loop. Align the resource scope and loop scope, await teardown cleanly, and verify in multiple test orders."),
      ask("How do you prove your test suite tests the *release wheel* rather than your local source checkout?",
        "Build the wheel, install it into a brand-new venv, run pytest from outside the source tree (with no `sys.path` hacks), and verify `pkg.__file__` points inside `site-packages`. Also test the generated console launcher script directly because it covers packaging failures that `python -m` alone misses.")
    ], [
      ex(1, "Predict pytest output for parametrized IDs", "Easy",
        [
          "In `test_counts.py`, `test_total` has 3 cases and `test_invalid` has 2 cases. How many total test items does `pytest` collect across the whole file, and what exact test ID fails if someone breaks the `bool` check?"
        ],
        "Count each parametrized tuple plus the standalone tests.",
        [
          "Pytest collects **8** test items: 3 (`test_total`) + 2 (`test_invalid`) + 1 (`test_limit`) + 1 (`test_queue`) + 1 (`test_command`) = 8.",
          "If the `bool` check breaks, **`test_invalid[boolean]`** fails immediately with a clear, self-documenting ID."
        ]
      ),
      ex(2, "Spot the broken yield-fixture teardown", "Medium",
        [
          "A fixture acquires a temporary lock file, opens a database connection, and then runs `yield conn`. After `yield`, it closes `conn` and deletes the lock file. If opening the database connection raises `ConnectionError`, is the lock file deleted? How do you fix it?"
        ],
        "When does code after `yield` execute if setup fails *before* `yield`?",
        [
          "No! If setup raises *before* reaching `yield`, pytest never runs the teardown code after `yield`, leaving the stale lock file behind.",
          "Wrap setup in a `try/finally` block or use `contextlib.ExitStack` so every partially acquired resource is released immediately on setup failure."
        ]
      ),
      ex(3, "Design a subprocess CLI negative test", "Challenging",
        [
          "Write a pytest test `test_command_rejects_negative` (marked `@pytest.mark.integration`) that runs `batchmeter.cli` via `subprocess.run` with `\"-5\"`, verifies `returncode == 2`, and confirms `\"nonnegative\"` appears in `stderr`."
        ],
        "Set `check=False` on `subprocess.run` so you can assert the non-zero `returncode` explicitly.",
        [
          py("Negative CLI integration test", `
@pytest.mark.integration
def test_command_rejects_negative(tmp_path: Path) -> None:
    result = subprocess.run(
        [sys.executable, "-I", "-m", "batchmeter.cli", "3", "-5"],
        capture_output=True,
        text=True,
        cwd=tmp_path,
        timeout=5,
        check=False,
    )
    assert result.returncode == 2
    assert "nonnegative" in result.stderr
`),
          "Using `-I` and `cwd=tmp_path` guarantees the subprocess exercises the installed wheel without touching the repository checkout."
        ]
      )
    ], [
      quiz(
        mcq(
          "In `batchmeter/pyproject.toml`, what does `--strict-markers` in `pytest` `addopts` protect you from?",
          [
            "Forgetting to `await` a coroutine inside a fixture",
            "Slow tests exceeding 5 seconds",
            "Accidentally passing a misspelled marker name like `-m integraton` without pytest complaining",
            "Using mutable defaults inside test functions"
          ],
          2,
          "`--strict-markers` turns unregistered marker names into collection errors, catching typos immediately instead of silently skipping the intended test suite."
        ),
        mcq(
          "Why does `test_counts.py` pass `iter(values)` instead of `values` to `total(...)`?",
          [
            "To prove `total()` works on any single-pass `Iterable` (not only indexable lists)",
            "Because `pytest.mark.parametrize` forbids passing lists directly",
            "Because `total()` mutates its input list in place",
            "To make `test_total` run asynchronously"
          ],
          0,
          "Wrapping the list in `iter()` tests the broader `Iterable[int]` contract declared by `total()`, ensuring it does not accidentally depend on `len()` or indexing."
        ),
        mcq(
          "In `pytest-asyncio` with `asyncio_mode = \"strict\"`, how must an async generator fixture like `counts` be decorated?",
          [
            "`@pytest.mark.asyncio`",
            "`@pytest_asyncio.fixture`",
            "`@pytest.fixture(async=True)`",
            "`@asyncio.coroutine`"
          ],
          1,
          "Strict mode requires async tests to carry `@pytest.mark.asyncio` and async fixtures to use `@pytest_asyncio.fixture` explicitly."
        ),
        mcq(
          "A `yield` fixture runs `acquire_a()`, then `acquire_b()`, then `yield`. If `acquire_b()` raises an error, what happens to the teardown code written after `yield`?",
          [
            "Pytest runs the teardown after `yield` normally",
            "Pytest retries `acquire_b()` once before failing",
            "Pytest moves teardown into a separate thread",
            "Code after `yield` does **not** run, so `acquire_a()` leaks unless guarded with `try/finally` or `ExitStack`"
          ],
          3,
          "Pytest only registers the post-`yield` teardown *after* `yield` is reached. Partial setup failures must clean up earlier resources explicitly using `try/finally` or `ExitStack`."
        )
      )
    ]),

    // =========================================================================
    // 10. Mocking
    // =========================================================================
    lesson([
      "A **test double** lets you isolate and control a boundary (an HTTP API, clock, filesystem, or payment gateway) without hitting the real world. Pick the **simplest double** that exposes the bug you care about: a **stub** returns canned answers, a **mock** records how it was called, and a **fake** is a small working in-memory implementation of the dependency.",
      "Assert on **interactions** (like `call_count == 2`) only when the interaction *itself* is the contract — for instance, proving your code replays an uncertain write exactly once with the same idempotency key and never retries a conflict. If callers only care about the returned number, asserting the exact order of private helper calls makes refactoring painful without catching real bugs.",
      glossary(
        ["stub", "A simple double that returns hard-coded responses or raises configured errors without asserting call history."],
        ["mock", "A double that records calls, arguments, and await counts so tests can assert *how* a dependency was used."],
        ["fake", "A lightweight, real-working substitute (like an in-memory dict store) that enforces actual domain rules such as duplicate rejection."],
        ["patch", "A `unittest.mock` helper that temporarily swaps an attribute or binding inside a `with` block or decorator and restores it afterward."],
        ["autospec=True", "Constrains a mock to match the real object's signature and attributes, catching misspelled names and wrong argument counts."]
      )
    ], [
      h("The #1 rule of patching: patch where it is looked up"),
      "If module `service.py` runs `from client import send`, then `service` now holds **its own local binding** named `send`. Patching `client.send` leaves `service.send` pointing straight at the real function! Always patch the name **looked up by the code under test** (`service.send`), or better yet, pass the collaborator in explicitly (dependency injection).",
      h("Choosing the right test-double tool"),
      table(
        ["Technique", "What it catches", "What can still fail"],
        ["`autospec=True`", "Wrong argument counts and nonexistent attributes on the real object", "A valid call signature can still violate real service behavior."],
        ["`spec_set=True`", "Reading or *assigning* unknown attribute names", "Attributes created dynamically inside `__init__` may be invisible on the class."],
        ["`AsyncMock`", "Records `await` calls separately from mere synchronous calls", "Configured return values can hide broken cancellation or streaming logic."],
        ["pytest `monkeypatch`", "Scoped, auto-restored changes to env vars, attributes, dicts, and paths", "Process-wide mutations can race with concurrent threads."],
        ["Stateful fake", "Multi-step sequences like duplicate writes, conflicts, and retries", "Durability and cross-process locking still need real integration tests."]
      ),
      "Note that `autospec=True` introspects the target object; if inspecting a live object triggers descriptors or properties that open network connections, prefer a small interface or inert instance. Use `side_effect` deliberately to script realistic failure sequences."
    ], [
      h("Example 1: Testing an idempotent retry with a fake + autospecced spy"),
      py("10/submissions.py · retry only an explicitly idempotent boundary", `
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
      output("Expected output", `
one write, one replay, one rejected conflict
`),
      h("Example 2: Reversible env overrides with pytest monkeypatch"),
      py("batchmeter/tests/test_environment.py · reversible configuration override", `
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
      h("Walkthrough"),
      steps(
        "In `10/submissions.py`, the module binds `send = store.send` at import time. The test patches **that exact alias** (`patch.object(sys.modules[__name__], \"send\", autospec=True)`), not `ReceiptStore.send`.",
        "`ambiguous(fake.send)` writes into `fake.rows` *first* and then raises `TimeoutError` on the first call — faithfully modeling a lost network acknowledgement after the server already committed!",
        "The spy confirms `submit(\"order-4\", b\"paid\")` retried with the exact same key and payload, while `fake.rows` proves only one record survived.",
        "Replaying `\"order-4\"` with conflicting payload `b\"cancelled\"` raises `ValueError` and stops at `call_count == 3` (no retry on conflict). Keep in mind this single-process fake models neither a durable database nor real network partitions.",
        "In `test_environment.py`, `monkeypatch.context()` narrows an env override to one `with` block and automatically restores `BATCH_LIMIT` afterward. Remember: code that read `os.environ` at import time will not notice later `monkeypatch` edits — inject settings or test startup in a subprocess."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Unconstrained `MagicMock` silently accepting typos:** A plain `MagicMock()` lazily invents child mocks for any misspelled method name (like `mock.snd(...)`) and acts truthy in `if` checks! Always use `autospec=True` / `spec_set=True` and concrete return values, plus a negative test.",
        "**Mocking every database cursor call:** Over-mocking SQL internals couples tests to implementation trivia and misses real SQL bugs. Use a stateful in-memory fake for domain rules and a temporary real database for transaction/uniqueness tests — backed by a small contract suite shared by both.",
        "**Forgetting `assert_awaited_*` on async mocks:** Calling an async function returns a coroutine object without running it. Calling `assert_called_once()` passes even if the caller forgot `await`! Use `AsyncMock` and `assert_awaited_once_with(...)`.",
        "**Patching the definition instead of the lookup:** Patching `client.send` when the caller imported `from client import send` leaves the real function running inside the test."
      )
    ], [
      takeaway(
        "Choose the least elaborate test double that exposes the bug: stub for canned data, fake for real state/conflict semantics, mock when the interaction *is* the contract.",
        "Always **patch where the name is looked up** — or inject collaborators explicitly so patching is unnecessary.",
        "Pass `autospec=True` (or `spec_set=True`) so misspelled method names and wrong signatures fail loudly instead of creating lazy child mocks.",
        "For async dependencies, use `AsyncMock` and `assert_awaited_once_with(...)` — treat unawaited coroutine warnings as bugs."
      ),
      ask("An async publisher test passed assert_called_once(), yet nothing was ever sent in production. Why?",
        "Calling an `async def` function without `await` simply creates a coroutine object and counts as a synchronous 'call' — so `assert_called_once()` passes even though the coroutine never executed! Use `AsyncMock` with `assert_awaited_once_with(...)`, verify a real side effect in an integration test, and treat `RuntimeWarning: coroutine was never awaited` as a failing defect."),
      ask("Your unit test passes after mocking a TimeoutError, yet production creates duplicate rows when a response drops. What must your fake model?",
        "Model an **ambiguous failure**: perform the write inside the fake *first*, then raise `TimeoutError` simulating a lost acknowledgement. Assert that the retry reuses the exact same operation ID, that only one record exists afterward, and that a conflicting payload is rejected. Then verify the durable uniqueness constraint against a real database under concurrent requests.")
    ], [
      ex(1, "Find the wrong patch target", "Easy",
        [
          "`billing.py` begins with `from http_client import post` and calls `post(url)` inside `charge()`. A test runs `with patch(\"http_client.post\") as mock_post: billing.charge()`, and unexpectedly makes a real HTTP request! Why, and what is the one-line fix?"
        ],
        "Which module's namespace does `charge()` look up when resolving `post`?",
        [
          "`from http_client import post` bound a local reference named `post` inside `billing`'s module namespace. Patching `http_client.post` swaps the attribute on `http_client`, leaving `billing.post` pointing at the original function.",
          "Fix it by patching where `post` is looked up: `with patch(\"billing.post\", autospec=True) as mock_post:` (or pass `post` as a parameter to `charge()`)."
        ]
      ),
      ex(2, "Catch a typo with autospec=True", "Medium",
        [
          "In `10/submissions.py`, suppose `submit()` accidentally calls `send(key, payload, retry=True)` (an argument `ReceiptStore.send` does not accept). Compare what happens with a plain `patch.object(..., \"send\")` versus `patch.object(..., \"send\", autospec=True)`."
        ],
        "Does a plain `MagicMock` validate parameter names?",
        [
          "A plain `MagicMock` accepts **any** positional or keyword arguments, so the test passes happily and ships a guaranteed `TypeError` to production!",
          "With `autospec=True`, `spy` enforces the real signature `(key: str, payload: bytes) -> str`, immediately failing the test with `TypeError: got an unexpected keyword argument 'retry'`."
        ]
      ),
      ex(3, "Test an async sender properly", "Challenging",
        [
          "You have `async def publish(send, event): send(event)` (the author forgot `await`!). Write the test assertion using `AsyncMock` that catches this bug immediately, and explain why `send.assert_called_once()` misses it."
        ],
        "Compare `assert_called_once()` and `assert_awaited_once_with()` on `AsyncMock`.",
        [
          py("Catching a missing await with AsyncMock", `
from unittest.mock import AsyncMock
import pytest

@pytest.mark.asyncio
async def test_publish_awaits_send() -> None:
    sender = AsyncMock()
    await publish(sender, {"id": 1})
    sender.assert_awaited_once_with({"id": 1})
`),
          "`sender.assert_called_once()` passes because calling an `AsyncMock` creates a coroutine object without running it. `sender.assert_awaited_once_with(...)` fails immediately with `AssertionError: Expected await to be called once. Called 0 times.`"
        ]
      )
    ], [
      quiz(
        mcq(
          "What is the key difference between a **fake** and a **mock**?",
          [
            "A fake implements a lightweight working version of the dependency (e.g., an in-memory dict enforcing uniqueness); a mock records interactions for assertions",
            "A fake can only be used with `asyncio`; a mock only works synchronously",
            "A fake always hits the real production database",
            "A mock cannot return values or raise exceptions"
          ],
          0,
          "Fakes carry small, realistic working logic (like `ReceiptStore` rejecting conflicting replays). Mocks focus on recording call/await interactions."
        ),
        mcq(
          "In `10/submissions.py`, why does `ambiguous(fake.send)` call `real(key, payload)` *before* raising `TimeoutError`?",
          [
            "Because `patch.object` requires at least one successful call first",
            "To avoid triggering `autospec=True`",
            "To realistically simulate a lost network acknowledgement after the server already committed the write",
            "Because Python raises `RuntimeError` if `TimeoutError` is raised before mutating a dict"
          ],
          2,
          "The nastiest timeout bug happens when the write *succeeded* remotely and only the reply was lost. Writing first and then raising `TimeoutError` tests whether retries safely reuse the same idempotency key."
        ),
        mcq(
          "You want a test mock to fail immediately if someone reads OR assigns an attribute name that doesn't exist on the real class. Which flag is strictest?",
          [
            "`new_callable=list`",
            "`spec_set=True`",
            "`return_value=None`",
            "`unsafe=True`"
          ],
          1,
          "`spec_set=True` rejects both getting and setting unknown attribute names (whereas plain `spec=True` allows assigning new attributes)."
        ),
        mcq(
          "A service reads `LIMIT = int(os.environ.get(\"BATCH_LIMIT\", \"100\"))` at module top level. Why does `monkeypatch.setenv(\"BATCH_LIMIT\", \"7\")` inside a test fail to change `LIMIT`?",
          [
            "`monkeypatch.setenv` only accepts integers, not strings",
            "`monkeypatch` automatically resets before the test body runs",
            "`os.environ` ignores keys starting with `BATCH_`",
            "`LIMIT` was already evaluated once during import, so changing `os.environ` afterward does not re-run that assignment"
          ],
          3,
          "Reading env vars at import time freezes the value before tests can override it. Read configuration inside a function/loader or inject settings explicitly."
        )
      )
    ]),

    // =========================================================================
    // 11. Ruff
    // =========================================================================
    lesson([
      "Code quality tools split into three distinct jobs, even when one fast binary does all three: a **formatter** (`ruff format`) makes layout and line breaks consistent, a **linter** (`ruff check`) flags suspicious code and bug patterns, and **import sorting** (rule family `I`) groups and alphabetizes imports. Think of it like editing a newspaper: the formatter sets the fonts and margins, the linter proofreads for grammar errors, and import sorting alphabetizes the bibliography.",
      "Keep your repo's policy reproducible and make CI **read-only** (`ruff check` and `ruff format --check` — never silently rewriting files in CI). When adopting Ruff in a legacy codebase, separate mechanical formatting churn from behavior-changing lint fixes so code reviews stay small and safe.",
      glossary(
        ["formatter", "A tool (`ruff format`) that rewrites whitespace, quotes, and line wrapping into one deterministic style without changing semantics."],
        ["linter", "A static analyzer (`ruff check`) that flags unused imports, undefined names, bug patterns, and modernization opportunities."],
        ["noqa", "An inline comment (e.g., `# noqa: B008`) that suppresses a specific lint rule on one line when justified."],
        ["pre-commit", "A Git hook runner that checks or formats staged files locally before a commit is created."],
        ["target-version", "The oldest Python version Ruff assumes your code must support (e.g., `py313`), controlling valid syntax and `UP` upgrades."]
      )
    ], [
      h("How Ruff analyzes code"),
      "Ruff performs fast static analysis and formatting **outside the Python interpreter** — it parses your source files directly without importing or executing your application. Note that `target-version = \"py313\"` tells Ruff which syntax and `UP` modernization rules are legal; it is independent from whichever Python interpreter actually runs your tests.",
      h("Rule families configured in batchmeter"),
      table(
        ["Rule family or tool", "Purpose in this project"],
        ["`E4`, `E7`, `E9`, and `F`", "Catches selected style issues, undefined names, syntax problems, and unused imports (Pyflakes/pycodestyle)."],
        ["`I`", "Import grouping and sorting (isort-equivalent). Applied via `ruff check --fix`."],
        ["`B`", "Common bug patterns (flake8-bugbear), such as mutable default arguments and risky exception handling."],
        ["`UP`", "Modernizes constructs allowed by `target-version` (pyupgrade-equivalent)."],
        ["`ruff format`", "Applies consistent formatting. It does **not** sort imports or enforce lint rules."]
      ),
      "Ruff can replace much of a Flake8 + isort + Black stack, but compare your exact Flake8 plugin list before removing anything — some niche third-party plugins have no equivalent. Also note Black-compatible does not guarantee byte-for-byte identical output on every single edge case. Pick **one** formatter as the single authority."
    ], [
      h("Step 1: Read-only CI quality gate"),
      sh("batchmeter/quality.sh · read-only CI gate from the package root", `
#!/bin/sh
set -eu
uv lock --check
ruff check src tests
ruff format --check src tests
mypy src
pyright
python -m pytest -q
`),
      "Run this inside a prepared tool environment with the current wheel installed. Complete Ruff settings live in `batchmeter/pyproject.toml` (Lesson 3). `set -eu` stops immediately on the first failed check — if you want *all* diagnostics at once, run each tool as its own parallel CI job.",
      h("Step 2: Local pre-commit hooks using project-provisioned tools"),
      yaml("batchmeter/.pre-commit-config.yaml · use project-provisioned tools", `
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
      h("Step 3: Everyday developer workflow"),
      sh("Developer workflow · review modifications before committing", `
ruff check --show-settings src/batchmeter/cli.py
ruff check --fix src tests
ruff format src tests
ruff check src tests
ruff format --check src tests
`),
      h("Walkthrough"),
      steps(
        "`ruff check --show-settings` prints the exact resolved config, `target-version`, and rules Ruff applies to that specific file — the fastest way to debug config surprises in nested repos.",
        "`ruff check --fix` runs safe auto-fixes (including `I` import sorting); `ruff format` then formats layout consistently.",
        "Running `ruff check` and `ruff format --check` afterward verifies the second pass makes zero changes — confirming the pipeline is stable (idempotent).",
        "The `local` pre-commit hooks (`language: system`) invoke the exact project-provisioned `ruff` executable on `PATH`. Remember: if a hook edits a staged file, review the diff and re-stage before committing."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Deleting 'unused' imports with side effects:** An import flagged as unused (`F401`) might actually register a plugin or expose a public re-export in `__init__.py`. Make re-exports explicit (`__all__` or `as`) and replace hidden import-time registration with explicit setup.",
        "**Running unsafe auto-fixes blindly:** Avoid broad `--unsafe-fixes` sweeps across a codebase without reviewing diffs and running tests.",
        "**Dueling formatters:** Running Black in the editor, isort in a hook, and Ruff in CI makes files ping-pong back and forth forever. Standardize on one formatter and pinned tool version.",
        "**Nested config surprises:** Ruff picks up the nearest `pyproject.toml` or `ruff.toml`. Always inspect `--show-settings` on the failing file.",
        "**Blanket `# noqa` comments:** Always specify exact rule codes (`# noqa: F401`) with a short reason, and remove suppressions once fixed."
      )
    ], [
      takeaway(
        "Formatting (`ruff format`), linting (`ruff check`), and import sorting (`I` via `ruff check --fix`) are three distinct steps even though one binary runs them all.",
        "Run Ruff in **read-only** mode in CI (`ruff check` and `ruff format --check`), and run fixers locally with reviewed diffs.",
        "Pick one formatter and pin its version across editors, pre-commit hooks, and CI so two passes produce zero extra edits.",
        "In legacy repos, separate mechanical formatting PRs from behavior-changing lint fixes and stage rule families incrementally."
      ),
      ask("CI keeps alternating between two different formatting styles on the same file. Which evidence should you collect?",
        "Inventory every formatter and import sorter run by developers' editors, pre-commit hooks, and CI — including their exact versions and config root directories. Reproduce the sequence twice on a clean checkout. A healthy pipeline is **idempotent**: the second pass produces zero diffs."),
      ask("Should a large legacy repository turn on every Ruff rule (select = [\"ALL\"]) on day one?",
        "No. Start with high-confidence correctness rules (`E4`, `E7`, `E9`, `F`), baseline existing code, and introduce extra families (`I`, `B`, `UP`) in staged, reviewed PRs. Keep mechanical formatting separate from semantic fixes, verify whether any Flake8 plugins lack Ruff equivalents, and assign owners to documented exceptions.")
    ], [
      ex(1, "Sort out what ruff format does (and doesn't do)", "Easy",
        [
          "A developer adds three messy unsorted imports and an unused variable `x = 1`, then runs `ruff format src`. Will `ruff format` sort the imports or remove `x`? What command handles each?"
        ],
        "Distinguish formatting from linting/import sorting.",
        [
          "`ruff format` only reformats whitespace, quotes, and line wrapping — it does **neither** import sorting nor unused-variable checks.",
          "`ruff check --fix src` sorts imports (rule `I`), and `ruff check src` reports `x = 1` as an unused variable (`F841`) for you to fix safely."
        ]
      ),
      ex(2, "Debug a mysterious Ruff rule mismatch", "Medium",
        [
          "Ruff passes on your laptop for `src/batchmeter/cli.py`, yet CI flags an `UP` (pyupgrade) warning on the exact same file. List the two commands/checks you run first to explain the difference."
        ],
        "Check effective settings and tool versions.",
        [
          sh("Compare resolved config and version", `
ruff --version
ruff check --show-settings src/batchmeter/cli.py
`),
          "Compare `ruff --version` and the resolved `target-version` / `select` list between your laptop and CI. A newer Ruff version or a different nearest `pyproject.toml` explains almost every mismatch."
        ]
      ),
      ex(3, "Make an explicit re-export pass F401", "Challenging",
        [
          "In `pkg/__init__.py`, you write `from pkg.core import total` so callers can do `from pkg import total`. Ruff flags `F401` (unused import) inside `pkg/__init__.py`. Why is blindly deleting the line wrong, and what are the two clean fixes?"
        ],
        "How does Ruff (and mypy/Pyright) recognize an intentional public re-export?",
        [
          "Deleting the line breaks the package's public API (`from pkg import total` raises `ImportError`).",
          py("Two clean ways to mark a public re-export", `
# Option 1: explicit __all__
from pkg.core import total
__all__ = ["total"]

# Option 2: redundant alias (PEP 484 convention)
from pkg.core import total as total
`),
          "Both signal clearly to Ruff, mypy, and Pyright that `total` is intentionally exported rather than left behind by mistake."
        ]
      )
    ], [
      quiz(
        mcq(
          "Which Ruff command enforces the `I` (import sorting) rule in CI *without* editing files?",
          [
            "`ruff format --check src tests`",
            "`ruff check src tests` (with `\"I\"` in `select`)",
            "`ruff format --sort-imports src tests`",
            "`ruff check --fix src tests`"
          ],
          1,
          "Import sorting is a lint rule (`I`), so `ruff check` verifies it in read-only mode (and `ruff check --fix` applies it locally). `ruff format` does not sort imports."
        ),
        mcq(
          "Does `ruff check` import your Python modules or execute top-level code to lint them?",
          [
            "Yes, it executes every file inside an isolated venv",
            "Only when `target-version = \"py313\"` is set",
            "No — Ruff parses and analyzes source text statically outside the Python interpreter",
            "Only for files ending in `.pyi`"
          ],
          2,
          "Ruff is a static analyzer written in Rust that operates purely on syntax/AST without importing or running your application code."
        ),
        mcq(
          "Why does `batchmeter/quality.sh` run `ruff format --check` instead of `ruff format`?",
          [
            "Because `ruff format` requires root permissions inside CI",
            "Because CI should be a read-only gate that fails on unformatted code rather than silently mutating the checkout",
            "Because `--check` fixes imports at the same time",
            "Because `ruff format` does not work with `set -eu`"
          ],
          1,
          "A read-only CI gate guarantees the committed code matches project standards without creating hidden uncommitted diffs during the build."
        ),
        mcq(
          "In a `.pre-commit-config.yaml` hook that uses `ruff check --fix`, what extra step must a developer remember if the hook modifies a staged file?",
          [
            "Delete `uv.lock` and re-run `uv sync`",
            "Commit with `--no-verify` forever",
            "Bump the version in `pyproject.toml`",
            "Review the automatic edits and re-stage the modified file before committing"
          ],
          3,
          "Fixing hooks update files in your working tree — inspect the diff to ensure behavior didn't change, then re-stage (`git add`) and re-commit."
        )
      )
    ]),

    // =========================================================================
    // 12. Static type checking
    // =========================================================================
    lesson([
      "A **static type checker** (mypy or Pyright) audits the *promises* your function signatures make across your codebase before code ever runs. A **runtime validator** (like `isinstance`, `type(...) is int`, or Pydantic) checks the *actual values* arriving from the outside world. Use **both** at external boundaries: untrusted `object` data enters, gets validated into a concrete type, and then flows cleanly into a strictly typed core.",
      "Think of static typing like a blueprint check before construction, and runtime validation like inspecting delivered bricks at the gate. Watch out for **`Any`** — one unchecked `Any` acts like a hole in the blueprint that silently lets strictly typed code accept almost anything.",
      glossary(
        ["Any / Unknown", "An escape-hatch type that disables type checking on every operation touching it, allowing incompatible values to slip through silently."],
        ["object", "The safe top type representing 'any Python value' — unlike `Any`, you *cannot* call methods or do arithmetic on `object` until you narrow it."],
        ["type narrowing", "Using executable checks (like `if type(raw) is not int: raise ...`) so the checker knows a variable has a narrower type afterward."],
        [".pyi stub", "A separate interface file describing type signatures for an untyped `.py` module without modifying its runtime code."],
        ["cast", "A typing hint (`typing.cast(int, x)`) that tells the checker to *assume* a type without performing any runtime check."]
      )
    ], [
      h("How mypy and Pyright work"),
      "Both **mypy** and **Pyright** build semantic models of your source files and imported symbols *without* executing ordinary application logic. They differ slightly in type inference, narrowing, handling of unknown types, and config flags. Set the target Python version explicitly — and for a library, check at least the **oldest** supported Python version while running tests separately.",
      h("Key static typing mechanisms"),
      table(
        ["Mechanism", "Useful behavior", "Review concern"],
        ["`mypy` strict", "Enables a bundle of stricter flags whose exact set can evolve across releases.", "Pin the checker version and review diffs on upgrade. Explicit `Any` can still sneak in."],
        ["`Pyright` strict", "Flags unknown/under-specified types and unsafe operations.", "Make sure Pyright points at the intended virtual environment and stub paths."],
        ["`.pyi` stub", "Supplies a static interface for a module without editing its `.py` source.", "An adjacent `.pyi` takes precedence during checking and can drift from runtime."],
        ["`py.typed`", "Signals that an installed package ships inline typing under PEP 561.", "Verify the file actually ships inside the built wheel."],
        ["`object`, narrowing, and `cast`", "Narrowing proves a type with real runtime checks; `cast` only *tells* the checker what to assume.", "Require a real invariant at every trust boundary."]
      ),
      "When wrapping a legacy untyped package, expose a narrow **typed adapter**. A stub declaring `-> object` forces callers to validate; a stub lying `-> int` for unverified JSON merely hides bugs. For huge SDKs, model only the slice you actually call and test it against the installed SDK version."
    ], [
      h("Step 1: Runtime legacy provider + conservative .pyi stub"),
      py("12/legacy_feed.py · runtime provider", `
def read(key: str, /) -> object:
    data: dict[str, object] = {"accepted": 12, "rejected": "4", "flag": True}
    return data.get(key)
`),
      py("12/legacy_feed.pyi · conservative static boundary", `
def read(key: str, /) -> object: ...
`),
      h("Step 2: Narrow at runtime before trusting the value"),
      py("12/checked_feed.py · narrow before doing arithmetic", `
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
      h("Step 3: Run both checkers plus stubtest"),
      sh("Run from examples/module4/12 with both checkers installed", `
python3.13 checked_feed.py
mypy --strict --python-version 3.13 checked_feed.py
pyright --pythonversion 3.13 checked_feed.py
python -m mypy.stubtest legacy_feed
`),
      output("Expected runtime output", `
rejected rejected
rejected flag
rejected missing
`),
      "The adjacent `.pyi` stub uses standard ellipsis (`...`) syntax and is read only by type checkers — Python itself always imports `legacy_feed.py`. `mypy.stubtest` compares runtime signatures against the stub to catch drift, while the three negative cases prove runtime narrowing catches `\"4\"`, `True`, and `None`.",
      h("Step 4: Incremental mypy rollout for a legacy repo"),
      toml("Incremental mypy configuration · alternative for a larger legacy repository", `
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
      "Treat this as a separate example policy — do not append a second `[tool.mypy]` table to `batchmeter/pyproject.toml`. With Pyright, start with a baseline `typeCheckingMode` plus a strict list of key paths. If two separate checkers add friction without extra value, standardize on one primary checker."
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Global `ignore_missing_imports = true`:** This silently turns every missing dependency into `Any`, blinding the checker downstream. Prefer targeted stubs, narrow `Protocol` interfaces, or module-specific overrides.",
        "**Bare `# type: ignore` comments:** Always attach an error code (e.g., `# type: ignore[arg-type]`) and turn on `warn_unused_ignores = true` so stale suppressions get cleaned up.",
        "**Using `cast()` as a shortcut:** `cast(int, raw)` does *zero* runtime checking. If `raw` is actually `\"4\"`, it crashes later far from the boundary.",
        "**`TYPE_CHECKING`-only imports breaking runtime introspection:** Guarding imports with `if TYPE_CHECKING:` prevents circular imports, but frameworks calling `typing.get_type_hints()` or Pydantic schema generation may fail at runtime if a referenced type isn't imported.",
        "**Over-trusting green type checks:** Static checking cannot prove database transactions, async cancellation safety, or compatibility with compiled C extensions."
      )
    ], [
      takeaway(
        "Combine **static type checking** (signature promises) with **runtime validation** (actual boundary values) — untrusted data enters as `object` and gets narrowed into a typed core.",
        "Prefer `object` over `Any`: `object` forces callers to prove the type before using it, whereas `Any` silently disables checking downstream.",
        "Adjacent `.pyi` stubs take precedence during checking; verify them with `mypy.stubtest` so they cannot drift from runtime code.",
        "Introduce strictness incrementally on domain/adapter modules and verify `py.typed` ships in your built wheel."
      ),
      ask("A module passes strict type checking, yet accepts an impossible operation at runtime and CI stays green. Where did type information disappear?",
        "Add a temporary `reveal_type(...)` call right at the boundary and trace backward to the first `Any` or `Unknown`. Common culprits are `ignore_missing_imports`, untyped decorators, lying `.pyi` stubs, or unchecked `cast()` calls. Fix the producer's signature or wrap the dependency inside a strictly typed adapter."),
      ask("Type checking passes cleanly inside your repo, yet downstream users report missing type information after installing your wheel. What should release tests verify?",
        "Inspect the built wheel archive for `py.typed` and any expected `.pyi` stub files. Then install the wheel into a fresh downstream project and type-check **both** a valid call and a deliberately invalid call, confirming which module path and Python interpreter the checker resolved.")
    ], [
      ex(1, "Compare object vs Any on arithmetic", "Easy",
        [
          "Suppose `legacy_feed.pyi` changed `def read(key: str, /) -> object: ...` to `def read(key: str, /) -> Any: ...`. What would `mypy --strict` and `pyright` say about `return read(\"rejected\") + 1`?"
        ],
        "Think about whether `Any` or `object` blocks `+ 1`.",
        [
          "With `-> object`, both mypy and Pyright **fail** with a type error because `object` does not support `+ 1` — forcing you to validate and narrow first.",
          "With `-> Any`, both checkers **silently pass** `read(\"rejected\") + 1` (assuming no `warn_return_any` flag catches it), letting `\"4\" + 1` crash with `TypeError` at runtime."
        ]
      ),
      ex(2, "Spot why cast() hides the bug", "Medium",
        [
          "Someone replaces the body of `checked_count()` in `12/checked_feed.py` with `return cast(int, read(key))`. Predict what happens when `mypy --strict` runs and when `checked_count(\"rejected\")` runs."
        ],
        "Does `typing.cast` execute any check at runtime?",
        [
          "`mypy --strict` **passes** because `cast(int, ...)` instructs the checker to trust you blindly (though `warn_redundant_casts` checks redundant casts, not unsafe ones from `object`).",
          "At runtime, `cast()` is a no-op that simply returns the input unchanged — so `checked_count(\"rejected\")` returns the string `\"4\"` instead of raising `ValueError`."
        ]
      ),
      ex(3, "Catch stub drift with stubtest", "Challenging",
        [
          "Suppose someone edits `12/legacy_feed.py` to rename the parameter or change `read(key: str, /)` to `def read(key: str, *, default: object = None) -> object:`, forgetting to update `12/legacy_feed.pyi`. Which tool in Section 3 catches that mismatch automatically, and why won't `mypy checked_feed.py` catch it?"
        ],
        "Remember which file mypy trusts when both `.py` and `.pyi` exist side by side.",
        [
          "When both exist, mypy and Pyright read **only `legacy_feed.pyi`** and ignore the `.py` implementation, so `mypy checked_feed.py` stays green while runtime callers break!",
          "`python -m mypy.stubtest legacy_feed` imports the real `.py` module and compares its actual runtime signature against the `.pyi` stub, failing immediately on the signature drift."
        ]
      )
    ], [
      quiz(
        mcq(
          "Why should an external untyped function's `.pyi` stub return `object` instead of `Any`?",
          [
            "`object` automatically converts JSON strings into ints",
            "`object` is forbidden inside `mypy --strict`",
            "`object` forces callers to validate and narrow the value before using it, whereas `Any` silently disables type checking downstream",
            "`Any` cannot be imported in Python 3.13"
          ],
          2,
          "`object` is the type-safe top type: you cannot index it or do arithmetic until runtime checks prove a narrower type. `Any` turns checking off."
        ),
        mcq(
          "When both `legacy_feed.py` and `legacy_feed.pyi` sit in the same directory, which file does Python import at runtime, and which file does mypy read?",
          [
            "Python imports `.py`; mypy reads `.pyi`",
            "Both Python and mypy read `.pyi`",
            "Python imports `.pyi`; mypy reads `.py`",
            "Mypy averages both files together"
          ],
          0,
          "`.pyi` stubs are static-analysis artifacts only. Python always executes `.py`, while type checkers give adjacent `.pyi` files precedence."
        ),
        mcq(
          "Which tool checks whether a `.pyi` stub has drifted out of sync with its real `.py` implementation?",
          [
            "`ruff format`",
            "`python -m mypy.stubtest`",
            "`pip check`",
            "`uv tree`"
          ],
          1,
          "`mypy.stubtest` inspects the live runtime module and verifies its signatures match the `.pyi` stub."
        ),
        mcq(
          "What risk comes with placing an import inside `if TYPE_CHECKING:`?",
          [
            "It slows down `ruff check` by 10×",
            "It prevents `py.typed` from entering the wheel",
            "It disables `mypy --strict` for that file",
            "Tools that inspect annotations at runtime (like `get_type_hints()` or Pydantic) can fail with `NameError` because the import never ran"
          ],
          3,
          "`TYPE_CHECKING` is `False` at runtime, so any runtime code evaluating annotations directly cannot find names imported solely inside that block."
        )
      )
    ]),

    // =========================================================================
    // 13. Dependency management
    // =========================================================================
    lesson([
      "Dependency management is a **full release and security lifecycle**, not a one-time `pip install`. In production you juggle four separate views: what you **requested** (`pyproject.toml`), what the resolver **chose** (`uv.lock`), the exact **artifact bytes** downloaded (SHA-256 hashes), and what is **actually running** inside the container right now (inventory / SBOM). When a security advisory (CVE) drops on a Friday afternoon, each view answers a different critical question.",
      "Follow the classic **application vs library** split: **applications** ship a tested lockfile so deployments stay reproducible; **libraries** publish compatible version *ranges* so downstream apps can resolve a shared dependency graph (while still locking their own test environments). Never force an incidental test dependency into your library's runtime requirements.",
      glossary(
        ["transitive dependency", "A package you did not ask for directly, pulled in because one of your direct dependencies requires it."],
        ["hash pinning", "Recording exact SHA-256 digests (`--hash=sha256:...`) so `--require-hashes` rejects any downloaded wheel whose bytes do not match."],
        ["SBOM", "Software Bill of Materials — a structured inventory listing every component, version, and origin inside a built artifact."],
        ["CVE", "Common Vulnerabilities and Exposures — a standardized identifier for a publicly known security flaw."],
        ["Dependabot / Renovate", "Automated bots that open pull requests when dependencies or lockfiles have newer or patched versions."]
      )
    ], [
      h("Four pieces of evidence (and what each one cannot prove)"),
      table(
        ["Evidence", "Question it answers", "What remains unknown"],
        ["Project metadata", "Which runtime and optional requirements did the author request?", "Which version and artifact actually won resolution?"],
        ["Lock plus markers", "Which candidates were selected for supported targets?", "Which subset was actually installed in this image?"],
        ["Artifact hashes", "Do the downloaded bytes match the reviewed expected bytes?", "Was the original artifact trustworthy and vulnerability-free?"],
        ["Installed inventory or SBOM", "Which packages and versions are present in one build?", "Is the vulnerable code path reachable, and is the advisory DB complete?"],
        ["Advisory scan", "Which known issues match the scanned components today?", "Unknown zero-days and unrelated OS packages need separate coverage."]
      ),
      h("Keeping updates sustainable"),
      list(
        "**Review transitive changes too:** Inspect which parent package introduced a vulnerable leaf, whether a tight version pin blocks an upgrade, and whether platform markers pick different versions on Windows vs Linux.",
        "**Watch build dependencies:** Build backends and hooks execute code during packaging even when absent from the final container. Track the build image separately from the runtime image.",
        "**Automate proposals, keep human ownership:** Tools like Dependabot and Renovate should have one owner per lockfile, group low-risk updates, separate major bumps for careful review, and fast-track security alerts — always backed by real artifact tests."
      )
    ], [
      h("Step 1: Deterministic inventory of the active interpreter"),
      py("13/inventory.py · deterministic inventory of the current interpreter", `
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
      h("Step 2: Generate a local SHA-256 hash pin"),
      py("13/wheel_pin.py · create a local hash pin for the reviewed lab wheel", `
from hashlib import file_digest
from pathlib import Path

dist = Path(__file__).resolve().parents[1] / "batchmeter" / "dist"
wheel = dist / "batchmeter-0.1.0-py3-none-any.whl"
with wheel.open("rb") as stream:
    digest = file_digest(stream, "sha256").hexdigest()
print(f"batchmeter==0.1.0 --hash=sha256:{digest}")
`),
      h("Step 3: Verify hash-pinned offline install and inspect inventory"),
      sh("From batchmeter · controlled installation and dependency inspection", `
python3.13 ../13/wheel_pin.py > reviewed.txt
uv venv --python 3.13 .audit-env
uv pip install --python .audit-env/bin/python --no-index --find-links dist --require-hashes -r reviewed.txt
uv pip check --python .audit-env/bin/python
.audit-env/bin/python ../13/inventory.py
uv tree --locked
`),
      output("Example inventory.py output", `
{
  "packages": [
    {
      "name": "batchmeter",
      "version": "0.1.0"
    }
  ],
  "python": "3.13.5"
}
`),
      h("Step 4: Optional online advisory scan with pip-audit"),
      sh("Optional online scan · for a reviewed, fully pinned third-party requirements export", `
uv export --locked --no-dev --no-emit-project --format requirements-txt -o runtime.txt
pip-audit --require-hashes -r runtime.txt
`),
      h("Walkthrough"),
      steps(
        "`inventory.py` reads `.dist-info` via `importlib.metadata`, normalizes package names using PEP 503 rules (`[-_.]+` → `-`, lowercased), rejects duplicate visible distributions (which make origin ambiguous), and sorts deterministically.",
        "This compact JSON inventory is **not** a full SBOM: it deliberately omits file paths, index URLs, artifact digests, OS libraries, provenance, and dependency edges.",
        "`wheel_pin.py` uses Python's `hashlib.file_digest` to stream the wheel and produce a `--hash=sha256:...` pin. For a real app, pin **every transitive requirement** from trusted reviewed inputs — regenerating hashes during deployment from an untrusted download defeats the check completely.",
        "Because `batchmeter` has no third-party runtime dependencies, `runtime.txt` is empty. Remember that a clean scan on an empty file says nothing about your *own* code, OS libraries, or image layers — and always treat a **failed scan** (e.g., network error) differently from a completed scan with zero findings."
      )
    ], [
      h("Common pitfalls & trade-offs"),
      list(
        "**Blindly forcing a transitive version override:** When a CVE hits a leaf package, check the actual deployed version, affected config, and reachability first. Prefer upgrading the introducing parent package or a compatible range through the resolver instead of forcing an untested version override.",
        "**Permanent untracked scanner exceptions:** Every accepted CVE waiver needs an advisory ID, written rationale, accountable owner, and **expiry date** so it gets re-reviewed automatically.",
        "**Locking once and never rescanning:** A lockfile freezes *versions*, not security knowledge. Schedule periodic scans against shipped container images even when your source code hasn't changed.",
        "**Leaking private package names to public scanners:** Review what package names an advisory scanner sends over the network, keep credentials out of lockfiles/layers, and separate build permissions from runtime permissions."
      )
    ], [
      takeaway(
        "Applications ship tested lockfiles; libraries publish compatible version ranges (while still locking their own dev/test environments).",
        "Keep metadata, lockfile, artifact hashes, installed inventory/SBOM, and advisory scans separate — each answers a distinct question.",
        "Always generate `--hash=sha256:...` pins from trusted reviewed inputs; regenerating them during deployment defeats integrity verification.",
        "Rescan shipped versions on a schedule, give CVE waivers an owner and expiry, and never confuse a *failed* scan with a *clean* scan."
      ),
      ask("A critical CVE affects a transitive library, yet the only patched version conflicts with an SDK version pin. What is your release plan?",
        "First confirm the deployed version, affected configuration, and whether the vulnerable code path is actually reachable in production. Look for a patched SDK release, a compatible backport, or a temporary feature restriction/mitigation. Test any candidate fix against the real adapter, and record time-limited mitigation, owner, and expiry date until a supported upstream fix ships."),
      ask("Two builds share the exact same uv.lock yet produce different wheel SHA-256 hashes. Does that prove tampering?",
        "Not by itself. Compare the exact artifact selected, target platform, index source, build inputs, and whether either build compiled from an `sdist` (where compiler versions, timestamps, or generated metadata can alter bytes). Quarantine unexpected artifacts until provenance and expected hashes are reconciled.")
    ], [
      ex(1, "Normalize package names like inventory.py", "Easy",
        [
          "In `13/inventory.py`, the regex `re.sub(r\"[-_.]+\", \"-\", name).lower()` normalizes distribution names. What do `\"My_Pkg\"`, `\"my..pkg\"`, and `\"MY-PKG\"` all normalize to, and why does `inventory.py` raise `ValueError` on a collision?"
        ],
        "Trace the `seen` set check in `inventory()`.",
        [
          "All three normalize to **`\"my-pkg\"`** (PEP 503 canonicalization).",
          "`inventory.py` raises `ValueError: duplicate visible distribution: my-pkg` because two visible distributions with the same canonical name make it ambiguous which copy Python will actually load."
        ]
      ),
      ex(2, "Spot the broken hash-verification pipeline", "Medium",
        [
          "A deploy script downloads wheels from the internet into `dist/`, runs `wheel_pin.py > reviewed.txt`, and immediately runs `pip install --require-hashes -r reviewed.txt`. Why does this provide zero protection against a compromised download?"
        ],
        "Where did the trusted SHA-256 hash come from?",
        [
          "Computing the hash from the *untrusted download itself* just proves the file matches itself — it guarantees nothing about whether the file was tampered with!",
          "Hashes must be generated earlier during a trusted review/lock step and stored separately (e.g., inside `uv.lock` or a committed `reviewed.txt`) so deployment verifies incoming bytes against the previously approved digest."
        ]
      ),
      ex(3, "Distinguish scan failure from a clean scan", "Challenging",
        [
          "A CI step runs `pip-audit --require-hashes -r runtime.txt || true` so flaky network issues don't break deploys. Explain why `|| true` is dangerous in security automation and describe the proper policy."
        ],
        "Compare exit status `0` (clean), non-zero with findings, and network timeout.",
        [
          "Appending `|| true` silently swallows **both** real critical CVE findings *and* failed scans caused by network errors, making a broken scanner look identical to a clean bill of health.",
          "Fail closed on findings, distinguish scanner infrastructure errors (retry/alert separately rather than claiming 'clean'), and track any temporary waiver explicitly with CVE ID, rationale, owner, and expiry date."
        ]
      )
    ], [
      quiz(
        mcq(
          "What is the recommended dependency strategy for a reusable Python **library** versus a deployed **application**?",
          [
            "Both should pin every dependency with `==` inside `[project].dependencies`",
            "Applications ship a tested lockfile; libraries publish compatible version ranges in `[project].dependencies` while locking their own dev/test environment",
            "Libraries ship a lockfile and delete `[project].dependencies`",
            "Applications should never use lockfiles because they block security updates"
          ],
          1,
          "Applications control their deployment environment and lock exact versions for reproducibility. Libraries must allow downstream applications to resolve shared dependency graphs without conflicting `==` pins."
        ),
        mcq(
          "You verify that a downloaded wheel matches its SHA-256 hash in `uv.lock`. What does that prove — and what does it **not** prove?",
          [
            "It proves the wheel has zero CVEs and zero bugs",
            "It proves the wheel works on every CPU architecture",
            "It proves the bytes match the previously recorded artifact; it does **not** prove the artifact is free of vulnerabilities or safe to execute",
            "It proves no OS packages in the container are outdated"
          ],
          2,
          "Hash verification ensures byte integrity against your expected artifact, not vulnerability-free code. You still need advisory scans and OS/container scanning."
        ),
        mcq(
          "Why does a frozen `uv.lock` file still need scheduled advisory scanning even when application source code never changes?",
          [
            "Because `uv.lock` deletes old hashes after 30 days",
            "Because new CVEs are discovered in already-shipped package versions after the lockfile was created",
            "Because Python automatically upgrades locked packages at midnight",
            "Because `pip-audit` modifies `pyproject.toml` on every run"
          ],
          1,
          "A lockfile freezes *which* versions you ship, not *what the world knows* about their security. New vulnerabilities appear continuously in existing versions."
        ),
        mcq(
          "Which field is mandatory on a well-governed security scanner exception (CVE waiver)?",
          [
            "A `--frozen` flag in `Dockerfile`",
            "An automatic `pip freeze` attachment",
            "A `# noqa: F401` comment in `__init__.py`",
            "Advisory ID, rationale, accountable owner, and an expiry date"
          ],
          3,
          "Without an advisory ID, written justification, accountable owner, and expiry date, temporary exceptions quietly become permanent blind spots."
        )
      )
    ])
  ]);
})();
