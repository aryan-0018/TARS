<div align="center">

<img src="apps/web/public/tars-icon.svg" width="76" height="76" alt="TARS" />

# TARS

**Local-first engineering workspace for traceable follow-through and decision-to-code enforcement.**

TARS indexes company documents and call recordings on your own hardware, gates extracted promises behind human approval, links every task to its exact source passage or transcript cue, and compiles architectural decisions into static code checks enforced at `pre-commit` and CI pull requests.

![Python 3.12](https://img.shields.io/badge/Python_3.12-0d1219?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0d1219?style=flat-square&logo=fastapi&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-0d1219?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-0d1219?style=flat-square&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-0d1219?style=flat-square&logo=sqlite&logoColor=white)
![Tree-sitter](https://img.shields.io/badge/Tree--sitter-0d1219?style=flat-square&logo=treesitter&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-0d1219?style=flat-square&logo=docker&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-0d1219?style=flat-square&labelColor=0d1219&color=1e293b)

[Why TARS](#why-tars) · [System Design](#system-design) · [Architecture](#architecture) · [Invariants](#built-in-architectural-invariants) · [CLI & CI](#cli--ci-integration) · [Quick Start](#quick-start) · [Security](#security-model--deployment) · [Benchmarks](#measured-host-latency)

</div>

---

## Why TARS

Meeting tools dump unverified tasks into cloud trackers with broken context, while architectural decision records (ADRs) rot in wikis disconnected from pull requests. TARS closes the loop locally:

| Failure Mode | Typical Tooling | TARS |
| --- | --- | --- |
| **Hallucinated tasks** | Auto-creates backlog tickets straight from LLM transcripts | Holds candidates in **Calls → Commitments** & **Tasks → Review** until a human confirms wording, owner, and deadline |
| **Lost provenance** | Links back to an entire meeting or doc folder | Jumps directly to the cited **transcript line (`mm:ss`)**, **discussion message**, or **highlighted document passage** |
| **Rotting ADRs** | Markdown files ignored during code review | Compiles decisions into **Tree-sitter AST & custom YAML checks** enforced in `pre-commit` and PR `SARIF v2.1.0` scans |
| **Concurrent edits** | Silent last-write-wins overwrites across tabs | **Transactional `409 Conflict` detection** merges disjoint fields and surfaces conflicts without dropping edits |
| **Data residency** | Requires external SaaS ingestion and third-party APIs | Single `--data` directory, loopback default (`127.0.0.1`), local **SQLite WAL + FTS5**, optional Ollama & CPU `faster-whisper` |

---

## System Design

### 1. Full-Text Retrieval & Clearance Filtering · `apps/api/core`
- Parses `.txt`, `.md`, `.pdf`, `.docx`, `.xlsx`, and `.pptx` via `MarkItDown` into **SQLite FTS5** (`porter unicode61` tokenizer) backed by WAL journaling.
- Ranks passages using **BM25**, title-match weighting, supersession recency, and time-decay activation (`UnifiedSearchService`).
- Applies row-level clearance (`EXECUTIVE_ONLY` / `CONFIDENTIAL` records withheld from non-executive roles) and tenant isolation (`is_demo` / `company_name`).

### 2. Call Ingestion, Idempotency & Conflict Merging · `apps/api/ingestion`
- Transcribes audio (`.wav`, `.mp3`, `.m4a`, `.webm`) on CPU via `faster-whisper` (`int8`), or ingests timed `.vtt`, `.srt`, and `.txt` transcripts directly.
- Extracts candidate pain points, feature requests, and verbal promises via a local Ollama cascade with deterministic heuristic fallback when no model server is running.
- **Idempotent Approval Gate**: Reviewing a commitment (`POST /api/ingestion/calls/{id}/commitments/{idx}/review`) persists one `ActionItemDTO`; retries return the existing task rather than creating duplicates.
- **Optimistic Concurrency (`409 Conflict`)**: Updates compare modified fields against last-known server values inside a SQLite transaction—disjoint changes merge automatically while overlapping edits preserve the saved record and keep the draft intact.

### 3. Decision Graph & Supersession Carryover · `apps/api/cortex`
- Any transcript timestamp, discussion message, or document excerpt promotes into a structured ADR (`docs/adr/`) tracked in a Kùzu / embedded property graph and relational `decision_sources` evidence pointers.
- Replacing a decision (`superseded_by`) preserves prior provenance and surfaces unfinished follow-up tasks on both the replacement record and `Tasks → Review`.

### 4. Decision-Derived Static Code Enforcement · `apps/api/cortex`, `tars_cli.py`
- Any architectural decision can be enforced as a code rule (`POST /api/cortex/decisions/{id}/enforce`), persisting `forbidden_patterns` (regex) and `target_files` (`fnmatch` globs) to `custom_invariants.yaml`.
- Evaluates `.py`, `.js`, `.ts`, `.tsx`, and `.jsx` using native **Tree-sitter** AST queries alongside custom decision rules.

### 5. Real-Time Sync & Compliance Audit Export
- State mutations broadcast over **Server-Sent Events (SSE)** so open tabs synchronize task handoffs, review approvals, and rule updates without polling.
- Dated snapshots (`Tasks → Review → Review history`) diff added, updated, and resolved items against the current agenda.
- `GET /api/core/audit/export` and `tars_cli.py export-audit` output a single JSON compliance bundle linking decisions, active/custom invariants, task activity logs, and review snapshots.

### Six Integrated Workspaces

| Workspace | Core Capability |
| --- | --- |
| **Knowledge** | Document catalog, Markdown heading outline, `Ctrl+F` passage search, grounded chat citations, Markdown export |
| **Calls** | Timed transcript scrubber, audio cue playback, commitment review queue, call-linked ADR creation |
| **Tasks** | `List`, `Board` (Kanban), `Review` queue, `Review history` diffs, field-level `Activity` trail, live SSE sync |
| **Decisions** | ADR registry, `What-If` counterfactual simulation, bidirectional `Open source` jumps, supersession carryover, rule promotion |
| **Architecture** | Tree-sitter violation inspector, custom YAML rule manager, external directory scan |
| **Onboarding** | Role-scoped 4-day checklists, interactive tour, isolated workspace wizard |

---

## Architecture

```mermaid
flowchart LR
    SPA["React 19 + TypeScript SPA<br/>(apps/web)"] <-->|"REST + SSE"| GW["FastAPI Gateway<br/>(run.py → apps/api/main.py)"]

    subgraph GWLayer["Gateway Boundary"]
        Auth["Origin Check · TrustedHost · Session / Access JWT"]
        RBAC["Clearance & Admin Guards · Ed25519 License Gate"]
    end

    subgraph Engines["Embedded Storage & Execution (--data root)"]
        SQLite["SQLite WAL + FTS5<br/>(memories, tasks, reviews, activity)"]
        Graph["Kùzu / Embedded Graph<br/>(decisions, call topology)"]
        AST["Tree-sitter C-AST<br/>+ Custom YAML Rules"]
        Whisper["faster-whisper CPU Worker<br/>+ VTT/SRT Parser"]
        Ollama["Optional Local Ollama<br/>(+ deterministic fallback)"]
    end

    GW --- Auth --- RBAC
    RBAC --> SQLite & Graph & AST & Whisper & Ollama
```

- **Degraded-Mode Resilience**: Without Ollama or Whisper weights, FTS5 BM25 search, `.vtt`/`.srt`/`.txt` ingestion, heuristic extraction, Tree-sitter AST checks, and multi-tab SSE workflows remain fully operational with zero external network calls.
- **Self-Contained State**: Passing `--data <dir>` binds SQLite databases, FTS5 indexes, uploaded media, `custom_invariants.yaml`, and generated ADRs under one isolated directory.

---

## Built-in Architectural Invariants

Defined in [`.tars/invariants.yaml`](.tars/invariants.yaml) and evaluated alongside workspace-specific rules from `custom_invariants.yaml`:

| Rule | Severity | Target Scope | Failure Mode Prevented |
| --- | --- | --- | --- |
| `INV-017` | `CRITICAL` | `**/*.py`, `**/*.ts`, `**/*.js` | Outbound HTTP calls inside database transaction blocks (pool exhaustion) |
| `INV-021` | `CRITICAL` | `**/*.py`, `**/*.ts`, `**/*.js` | Parameter-count mismatches in dynamic dispatch / rule interpreters |
| `INV-014` | `CRITICAL` | `**/*.py`, `**/*.ts`, `**/*.js` | References to deprecated feature flags listed in `.tars/flags.yaml` |
| `INV-008` | `CRITICAL` | `**/*.py`, `**/*.ts`, `**/*.js` | Unmasked secrets (`password`, `secret`, `token`, `api_key`, `ssn`, `pan`, `card`) in logger calls |
| `INV-API01` | `CRITICAL` | `apps/api/core/gateway.py`, `src/network/**`, `**/*.py` | Outbound external socket connections breaching local-only boundary |
| `INV-001` | `HIGH` | `apps/web/**`, `src/ui/**`, `src/views/**`, `src/controllers/**` | Direct database client imports or raw ORM/SQL execution in UI layers |
| `INV-004` | `HIGH` | `**/*.ts`, `**/*.js`, `**/*.tsx` | Storing auth tokens in `window.localStorage` instead of `HttpOnly` cookies |

---

## CLI & CI Integration

[`tars_cli.py`](tars_cli.py) runs static AST analysis, hook management, and compliance exports standalone—no running gateway required:

```sh
# 1. Check git staged changes (pre-commit sentinel)
python tars_cli.py check

# 2. Scan a directory and emit SARIF v2.1.0 annotations for GitHub PRs
python tars_cli.py check --path apps --format sarif --output tars.sarif

# 3. Install pre-commit sentinel (preserves foreign hooks unless --force is passed)
python tars_cli.py install-hook --repo .

# 4. Export decisions, active/custom invariants, task history, and optional scan findings
python tars_cli.py export-audit --path apps --output tars-audit.json
```

Observed CLI run across the application source tree:

```text
$ python tars_cli.py check --path apps --format text
[TARS] [OK] Check PASSED (129 file(s), 2411.02ms) - 0 violations.
```

Drop [`docs/examples/tars-guardrails.yml`](docs/examples/tars-guardrails.yml) into `.github/workflows/` to gate pull requests and upload line-level code scanning annotations via `github/codeql-action/upload-sarif`.

---

## Quick Start

### Docker Compose (Recommended)

```sh
docker compose up -d --build
```

Compiles the frontend and starts the FastAPI gateway on **http://127.0.0.1:7777**, persisting state to the `tars_data` volume and binding strictly to host loopback (`127.0.0.1:7777`). To include a containerized Ollama service:

```sh
docker compose --profile llm up -d --build
```

### Local Source Run (Python 3.12)

**Linux / macOS**
```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt -c constraints-linux-py312.txt
cd apps/web && npm ci && npm run build && cd ../..
python run.py --data ./tars-data --port 7777
```

**Windows (PowerShell)**
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Push-Location apps\web; npm ci; npm run build; Pop-Location
.\.venv\Scripts\python.exe run.py --data .\tars-data --port 7777
```

Open **http://127.0.0.1:7777** (`Explore demo` for pre-seeded examples, or `Create workspace` for a clean tenant).  
OpenAPI schema: `/docs` · Health probe: `/api/health` · UI walkthrough: [`START_HERE.md`](START_HERE.md).

<details>
<summary>Optional Local Model Configuration (Ollama & CPU faster-whisper)</summary>

- **LLM Generation**: Start Ollama at `http://localhost:11434` (`OLLAMA_BASE_URL` overrides this; Compose passes `http://host.docker.internal:11434`).
- **Audio Transcription**: Set `WHISPER_MODEL_PATH` to a local `faster-whisper` model directory before starting `run.py` to transcribe `.wav`/`.mp3`/`.m4a`/`.webm` recordings on CPU (`int8`).

</details>

---

## Security Model & Deployment

| Mode | Configuration | Access & Boundary Enforcement |
| --- | --- | --- |
| **Loopback Local** | Default (`127.0.0.1:7777`) | Rejects non-loopback `TARS_HOST` unless `--lan-origin` or `--container` is explicitly set |
| **Private LAN HTTPS** | `--lan-origin`, `--tls-cert`, `--tls-key` | Enforces private RFC1918/loopback host binding, TLS cert verification, and rate-limited PBKDF2 accounts ([guide](docs/PRIVATE_NETWORK.md)) |
| **Hosted Zero-Trust** | `CF-Access-Jwt-Assertion` JWKS | Validates Cloudflare Access JWTs, enforces `--data` directory locks via `.tars-instance.lock` ([guide](docs/HOSTED_DEPLOYMENT.md)) |

- **Privilege Boundaries**: Non-GET requests validate `Origin` / `Sec-Fetch-Site`. Registering or deleting custom rules, scanning external directories (`allow_external=True`), and exporting organization audit bundles require `require_installation_admin` (`403` otherwise).
- **Offline Ed25519 Licensing**: Self-hosted deployments can enforce signed `tars.license` tokens verified locally with `PyJWT` (`EdDSA`) and zero outbound calls (`TARS_REQUIRE_LICENSE=1`; unlicensed writes return `402`) via [`apps/api/licensing.py`](apps/api/licensing.py).

---

## Measured Host Latency

Measured locally on Windows (`Python 3.12.16`) against isolated temporary directories with `OLLAMA_BASE_URL=http://127.0.0.1:1`:

| Operation | Workload | Result |
| --- | --- | --- |
| **FTS5 BM25 + Activation Search** | `1,000` indexed chunks (`36.99 ms` bulk insert), `100` stemmed queries | **`15.69 ms`** p50 · **`17.96 ms`** p95 · **`19.52 ms`** p99 |
| **Tree-sitter AST + Custom Scan** | `129` source files across `apps/` × `5` runs | **`13.65 ms/file`** · **`73.3 files/sec`** (`1.76 s` median) |
| **SQLite WAL Concurrency** | `4` worker threads × `50` create/read pairs (`400` total ops) | **`226.5 ops/sec`** · **`57.78 ms`** pair p95 (`0` lock errors) |

---

## Repository Layout

| Path | Responsibility |
| --- | --- |
| [`run.py`](run.py) | Gateway entrypoint (`--data`, `--port`, `--lan-origin`, `--container`, TLS checks, directory lock) |
| [`tars_cli.py`](tars_cli.py) | Standalone CLI for staged/repo scans, SARIF v2.1.0 output, hook installation & audit export |
| [`apps/api/core/`](apps/api/core) | SQLite WAL + FTS5 schema, unified search, clearance RBAC, SSE bus, MCP bridge, licensing & audit export |
| [`apps/api/ingestion/`](apps/api/ingestion) | Document parsers, `faster-whisper` worker, Voice-to-Spec extraction, Action Hub & review history |
| [`apps/api/cortex/`](apps/api/cortex) | Decision graph, MADR writer, counterfactual simulator, Tree-sitter AST & custom invariant engine |
| [`apps/web/`](apps/web) | React 19 + TypeScript + Tailwind + Vite single-page workspace client |
| [`.tars/`](.tars) | Declarative invariant definitions (`invariants.yaml`) and deprecated flag registry (`flags.yaml`) |
| [`deploy/`](deploy) | `systemd` units, LAN environment template, and `cloudflared` ingress example |

---

## License

Licensed under the [MIT License](LICENSE).
