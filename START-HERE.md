# Welcome to the Python Field Guide

Start here to get up and running in two minutes.

## How to Open the Handbook

1. If you downloaded a ZIP file, **extract the entire archive** first. Do not open `index.html` from inside the ZIP preview.
2. Keep `app.js`, `styles.css`, and the `data/` folder in the **same folder** as `index.html`.
3. Double-click **`index.html`** to open it in any modern web browser.

> **No server required:** The handbook runs completely offline in your browser. Your reading progress and light/dark theme choice are saved automatically in browser local storage.

## How to Study Each Lesson

Every lesson follows the same beginner-friendly 7-part structure:

1. **Core mental model** — The big picture in plain English, a real-world analogy, and a **Key terms defined** box.
2. **Under the hood** — Step-by-step explanation of how Python actually works behind the scenes.
3. **Worked example & walkthrough** — Real Python code, expected output, and a line-by-line explanation.
4. **Common pitfalls & trade-offs** — Mistakes to watch out for and how to choose the right approach.
5. **Key takeaways & checkpoints** — A quick summary box plus deeper Q&A checkpoints.
6. **Practice exercises** — 3 hands-on problems (Easy → Medium → Challenging), each with a collapsible **Hint** and **Solution & Walkthrough**.
7. **Multiple-choice questions** — 4–5 interactive questions (options A–D) with instant feedback and a full **Answer Key & Explanations** at the end.

## Where the Runnable Code Lives

The browser handbook teaches the concepts. To actually **run** Python code, open a terminal and use Python 3.13+.

- **Modules 1 & 2** — Copy and run the inline code examples directly from the lesson pages.
- **Module 3 (`examples/module3/`)** — Ready-to-run concurrency, profiling, and performance lab scripts. See [examples/module3/README.md](examples/module3/README.md).
- **Module 4 (`examples/module4/`)** — Packaging, testing, typing, and the `batchmeter` sample app. See [examples/module4/README.md](examples/module4/README.md).
- **Module 5 (`pulseflow/`)** — The complete **PulseFlow** capstone project (source code, example data, tests, benchmarks, and packaged builds). Requires **Python 3.13+** and **Pydantic v2**. See [pulseflow/README.md](pulseflow/README.md).

## Try the Capstone Project

Select **Module 05 → PulseFlow reference implementation** in the sidebar to explore the interactive architecture diagram:

- Pick any of the **6 scenarios** (e.g., *Stored event*, *Invalid input*, *Circuit open*).
- Click **Next stage →** (or click any box) to trace a record through the pipeline and view the matching Python code.
- Open the expandable panels under **Source, setup & tests** to copy full files.
