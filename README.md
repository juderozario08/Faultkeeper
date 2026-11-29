# Faultkeeper

**Self-hosted, real-time error monitoring platform, drop-in compatible with the official Sentry SDKs.**

Faultkeeper captures crashes and exceptions from your applications, groups duplicates into issues, streams them to a live dashboard, and helps you understand *why* they happened. Point any official Sentry SDK at a Faultkeeper DSN and it just works, with no custom client required.

![Issue list with live updates (Tokyo Night dark theme)](docs/images/issues-dark.png)

| Issue detail: stack trace with source context and locals | Issue Insights: LLM root-cause analysis |
|---|---|
| ![Issue detail, light theme](docs/images/issue-detail-light.png) | ![Issue Insights, dark theme](docs/images/issue-insights-dark.png) |

> Status: **in active development.** See the [roadmap](docs/ROADMAP.md) for what is done and what is next.

---

## Features

| | Feature | Phase |
|---|---|---|
| 🔌 | **Sentry SDK compatible**: accepts the Sentry envelope protocol (`@sentry/browser`, `sentry-sdk` for Python, and more) | 1 |
| 🧬 | **Smart grouping**: stack-trace fingerprinting collapses thousands of identical events into one issue | 1 |
| ⚡ | **Real-time dashboard**: new issues and event counts appear instantly over WebSockets | 1 |
| 🧭 | **Rich context**: stack traces, breadcrumbs, tags, release, environment, browser/OS | 1 |
| 🛡️ | **Per-project rate limiting** and DSN key authentication at the ingest edge | 1 |
| 👥 | **Organizations, projects, and role-based access** (owner / admin / member) | 1 |
| 🌗 | **Light & dark themes**: Tokyo Night dark, Tokyo Night Day light, follows your OS | 1 |
| 💡 | **Issue Insights**: LLM-generated root-cause analysis and suggested fixes, using a local model by default | 1 |
| 🧪 | **Demo apps**: a buggy storefront (`@sentry/browser`) and API (`sentry-sdk` for Python) | 1 |
| 📦 | **Lightweight first-party SDK** (`faultkeeper-js`) written in TypeScript | 2 |
| 🚚 | **Kafka event pipeline** between ingestion and processing | 2 |
| 📈 | **ClickHouse analytics**: fast search and time-series charts over millions of events | 2 |
| 🦀 | **Rust ingest edge** (`relay/`) for high-throughput validation and rate limiting | 3 |
| 🗺️ | **Source map support**: un-minify JavaScript stack traces | 3 |

## Architecture at a glance

```
 Your app + Sentry SDK
         │  POST /api/<project_id>/envelope/
         ▼
 ┌────────────────┐   queue    ┌──────────────────┐        ┌──────────────┐
 │  Ingest edge   │──────────► │  Event pipeline  │──────► │  PostgreSQL  │
 │ auth · limits  │ Redis/Kafka│ normalize · group│        │ issues, meta │
 └────────────────┘            └────────┬─────────┘        └──────┬───────┘
                                        │ (phase 2)               │
                                        ▼                         ▼
                                 ┌─────────────┐          ┌───────────────┐
                                 │ ClickHouse  │ ◄──────► │ Django API +  │ ◄─► Issue Insights
                                 │  analytics  │          │ WebSockets    │     (Ollama / Gemini)
                                 └─────────────┘          └───────┬───────┘
                                                                  ▼
                                                        React + TypeScript dashboard
```

Full details: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Tech stack

| Layer | Technology |
|---|---|
| API & web app | Python 3.12, Django 5, Django REST Framework, Django Channels |
| Background processing | Celery |
| Storage | PostgreSQL 16, Redis 7, ClickHouse *(phase 2)* |
| Event bus | Apache Kafka (KRaft) *(phase 2)* |
| Ingest edge | Rust + axum *(phase 3)* |
| Frontend | React, TypeScript, Vite, TanStack Query, Emotion, ECharts |
| SDK | TypeScript |
| Infrastructure | Docker Compose, local check scripts |

## Quick start

> Requires Docker Desktop and Node.js 20+. Works on macOS, Linux and Windows. Everything runs locally and costs nothing.

```bash
git clone https://github.com/juderozario08/Faultkeeper.git
cd Faultkeeper
make run                  # start everything
make stop                 # stop everything (data is kept)
```

`make run` checks prerequisites, starts Docker if needed, installs dependencies on the first run, starts the backend stack, sets up Ollama for Issue Insights in the background (the first run downloads about 5 GB, the Ollama image and the `qwen2.5-coder:3b` model, while the demo is already usable; progress in `.run/ai-setup.log`), launches the dashboard and the demo shop, and opens them in your browser. Without `make`, run the scripts directly: `./scripts/start.sh` and `./scripts/stop.sh` (`scripts\start.cmd` and `scripts\stop.cmd` on Windows).

| `make` option | Script flag | Effect |
|---|---|---|
| `AI=0` | (omit `--ai` / `-Ai`) | skip Ollama; Issue Insights is off |
| `RESET=1` | `--reset` / `-Reset` | clear demo issues after starting |
| `NO_OPEN=1` | `--no-open` / `-NoOpen` | don't open the browser |

Other targets: `make restart`, `make reset` (clear demo issues), `make wipe` (stop and delete the database), `make logs`, `make check`.

In the Buggy Shop, browser bugs appear in the **Buggy Shop** project; API bugs appear there and in **Buggy Shop API** (the server-side crash, linked by a `backend_event_id` tag). Every click is reported, and events go through a same-origin `/tunnel` so ad blockers don't drop them.

| Service | URL |
|---|---|
| Dashboard | http://localhost:5173 |
| API | http://localhost:8000/api/0/ |
| Demo app ("Buggy Shop") | http://localhost:5174 |
| Demo API | http://localhost:5175 |

Sign in with `admin@faultkeeper.local` / `faultkeeper` (local demo account created by `seed_demo`). Reset demo data any time with `docker compose exec web python manage.py reset_demo`.

If [Ollama](https://ollama.com) is already installed and running natively (GPU-accelerated on Apple Silicon and Windows), `make run` uses it instead of the container.

## Checks

Run the whole CI pipeline locally: lint, type checks, 80+ backend and 60+ frontend tests, builds, a Docker smoke test, an end-to-end ingest check (300 events must group into exactly 7 issues), and the production image build.

```bash
./scripts/check.sh              # macOS / Linux   (scripts\check.cmd on Windows)
./scripts/check.sh --quick      # skip the Docker steps
./scripts/check.sh --install-hook   # run the quick checks before every git push
```

Run the full Sentry-style pipeline (Kafka + ClickHouse):

```bash
docker compose --profile full up --build
```

## Production image

A single container runs the API, the event pipeline (single-process mode, no Redis needed) and the built dashboard on one origin:

```bash
docker build -t faultkeeper .
docker run -p 8000:8000   -e DATABASE_URL=postgres://user:pass@host:5432/db   -e DJANGO_SECRET_KEY=change-me   -e DJANGO_ALLOWED_HOSTS=your.host -e DJANGO_CSRF_TRUSTED_ORIGINS=https://your.host   -e FAULTKEEPER_PUBLIC_URL=https://your.host   faultkeeper
```

## Sending your first error

Create a project in the dashboard, copy its DSN, and use the **official Sentry SDK**:

```js
import * as Sentry from "@sentry/browser";

Sentry.init({ dsn: "http://<public_key>@localhost:8000/<project_id>" });

throw new Error("Hello, Faultkeeper!");
```

```python
import sentry_sdk

sentry_sdk.init(dsn="http://<public_key>@localhost:8000/<project_id>")
1 / 0
```

The error appears on the dashboard in real time.

## Project layout

```
backend/            Django project (ingest, processing, issues API, realtime, insights)
frontend/           React + TypeScript dashboard
sdk/faultkeeper-js/ First-party TypeScript SDK
demo/buggy-shop/    Demo storefront with intentional bugs
demo/buggy-shop-api/ Demo Python API with intentional bugs
relay/              Rust ingest edge (phase 3)
loadtest/           Load-testing scripts and benchmark results
docs/               Architecture, protocol, decisions, roadmap
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md): components, data flow, data model, API
- [Ingest protocol](docs/PROTOCOL.md): the subset of the Sentry envelope protocol Faultkeeper accepts
- [Architecture Decision Records](docs/decisions/): why things are the way they are
- [Roadmap](docs/ROADMAP.md): phases and progress
- [Glossary](docs/GLOSSARY.md): events, issues, fingerprints, envelopes, DSNs…
- [Contributing](CONTRIBUTING.md): conventions, workflow, testing

## Benchmarks

5,000 events across 25 distinct bugs from 16 concurrent clients, on the local development stack ([details](loadtest/README.md)):

| | Result |
|---|---|
| Grouping accuracy | 5,000 events → exactly **25 issues** (random line numbers and IDs in every event) |
| Ingest throughput | **~200 events/s**, p99 **120 ms** (2× faster after moving ingest to async + native asyncio Redis) |
| Processing throughput | **150 events/s** with 4 Celery workers |

## Acknowledgements

Faultkeeper is an independent project and is not affiliated with or endorsed by Functional Software, Inc. (Sentry). It implements the publicly documented [Sentry SDK protocol](https://develop.sentry.dev/sdk/) so that the MIT-licensed official SDKs can report to it; no Sentry server code is used.
