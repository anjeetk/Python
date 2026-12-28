# Concurrency and performance lab files

Use CPython 3.13. Each two-digit directory matches a lesson in Module 3.
Run these examples from a terminal in a fresh interpreter with assertions enabled.
Open the handbook for the assumptions, interpretation and failure cases.

## Quick checks

Run the following from the directory containing index.html.

```bash
python3.13 examples/module3/02/shared_scan.py
python3.13 examples/module3/04/lag_probe.py
python3.13 examples/module3/07/last_seat.py
python3.13 examples/module3/10/retained_callbacks.py
```

- The shared scan requires operating-system shared memory and process creation.
- The lag probe deliberately blocks its private event loop during the control trial.
- The last-seat test deliberately reproduces overselling before demonstrating the fix.
- The retention probe temporarily holds about 4 MiB of sample buffers.
- The diagnostic watchdog in Lesson 08 uses process-wide faulthandler settings.
- Lesson 12 uses NumPy. The reference run used NumPy 2.2.4.
- The reference kernel in Lesson 13 uses only the standard library.

## Optional tools

Use a disposable Python 3.13 environment for optional packages.
The handbook itself has no external dependencies.
Run ownership_path.py with objgraph installed.
Memray, py-spy and Scalene are optional diagnostic tools described in the lessons.
Use a supported platform and check the installed CLI's help before recording.

For the native kernel comparison, enter examples/module3/13/ and use the activated environment.
Install the C compiler and Python development headers for your platform first.

```bash
python -m pip install "Cython>=3.0.11" setuptools numpy numba
cythonize -i -a energy_ext.pyx
python energy_reference.py
python kernel_check.py
```

The Cython file is extension source. Compile it before importing energy_ext.
Run kernel_check.py normally so sibling modules are importable.

## Verification

18 programs ran on Linux with CPython 3.13.5.
The optional ownership_path.py and kernel_check.py passed Python syntax checks only.
The Cython extension and external profiler commands were not run.
The timing measurements are illustrative and vary by host.
