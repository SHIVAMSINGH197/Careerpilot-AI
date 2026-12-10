# CareerPilot AI

An autonomous, human-in-the-loop career co-pilot built with **LangGraph**, **FastMCP**, **FastAPI**, and **Next.js**. Upload a resume (`PDF`, `DOCX`, or `TXT`)—the agent extracts your profile, searches live job listings, scores every match against your background, builds a prioritized skill-gap roadmap, and pauses for your approval before persisting anything to your SQLite tracker.

---

## Key Features

- **Autonomous Resume & Profile Parsing:** Extracts skills, experience, and inferred roles from `PDF`, `DOCX`, or `TXT` resumes with built-in prompt-injection sanitization. Optional target role and location fields automatically fall back to resume-inferred roles and `Remote` if left blank.
- **Iterative Live Job Search:** Queries real-time job listings via **Tavily** (`JOB_SEARCH_PROVIDER=tavily`) and automatically refines queries if initial results are sparse.
- **Semantic Match Scoring & Strategy Generation:** Evaluates each role against your resume using Google Gemini (`gemini-3.5-flash-lite`) with concurrency-controlled async calls, producing match percentages, tailored resume tweaks, and a prioritized skill-gap checklist.
- **Human-in-the-Loop (HITL) Approval Gate:** Streams live agent progress and MCP tool calls via Server-Sent Events (SSE), then pauses before saving so you can review, select, or discard shortlisted roles.
- **MCP-Backed Application Tracker (`FastMCP` + SQLite):**
  - Interactive status management (`Saved`, `Applied`, `Interviewing`, `Offer`, `Rejected`)
  - One-click removal (`✕`) for unwanted job listings
  - Priority-sorted **Skill-Gap Roadmap** (`High` → `Medium` → `Low`) with `✓ Done` completion cleanup
  - Instant **CSV** (`careerpilot-tracker.csv`) and **Markdown** (`careerpilot-plan.md`) plan exports
- **Observability & Evaluation:** Emits live node-level execution telemetry (`step_start`, `step_end`, `tool`) over SSE, supports optional LangSmith tracing (`LANGCHAIN_TRACING_V2=true`), and includes an automated offline `pytest` evaluation suite (`backend/tests/test_evals.py`).

---

## Architecture

```text
Next.js Frontend (SSE Client + Warm Editorial UI)
        │
        ▼  REST + Server-Sent Events (SSE)
FastAPI Backend (/api/runs, /api/tracker)
        │
        ▼  Stateful Orchestration + MemorySaver Checkpointer
LangGraph Agent Pipeline
  ├── parse_profile          (Resume extraction & injection guard)
  ├── search_jobs            (Live Tavily search + iterative query refinement)
  ├── evaluate_and_filter    (Gemini match scoring & ranking)
  ├── generate_strategy      (Resume tweaks & skill-gap roadmap)
  ├── hitl_approval          (Interrupt gate awaiting user confirmation)
  └── execute_tracker_actions
        │
        ▼  stdio MCP Subprocess
FastMCP Server (tracker_mcp.py) ──► SQLite (tracker.db)
  ├── save_job_to_tracker
  ├── update_application_status
  ├── get_tracked_applications
  └── log_skill_gap_plan
```

---

## Tech Stack

- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS
- **Backend:** Python 3.11+, FastAPI, Uvicorn, LangGraph, `google-genai`, `pypdf`, `python-docx`
- **Tooling & Persistence:** Model Context Protocol (`FastMCP` over `stdio`), SQLite (`sqlite3`)
- **Search & LLM:** Tavily Search API, Google AI Studio (`gemini-3.5-flash-lite`)

---

## Key Technical Decisions & Trade-offs

- **SQLite + Local `stdio` FastMCP vs. MongoDB / PostgreSQL:** Chose SQLite (`sqlite3`) behind a `FastMCP` `stdio` subprocess so anyone cloning or evaluating the repository can run it immediately with zero external database containers or connection strings. Relational `UNIQUE` constraints on job URLs handle deduplication cleanly, while encapsulating all database queries inside `tracker_mcp.py` makes migrating to hosted PostgreSQL or MongoDB a single-file swap.
- **In-Memory LangGraph `MemorySaver` + `--workers 1`:** Used `MemorySaver` for checkpointing the `hitl_approval` interrupt state without adding Redis or a separate checkpoint database, paired with `--workers 1` in Uvicorn so active run threads remain consistent in memory.
- **Bounded Search Refinement Loop:** Capped query-refinement retries inside `search_jobs` to prevent infinite agent loops when niche role/location queries return sparse listings.

---

## Known Limitations

- **Ephemeral Storage on Free Cloud Tiers:** On free-tier container hosts (such as Render's free instance), the local filesystem resets when the service sleeps or redeploys, clearing `tracker.db`.
- **Single-Worker Constraint:** Because LangGraph's `MemorySaver` stores active thread state in process memory, the backend must run with `--workers 1` unless backed by a persistent checkpointer (such as `SqliteSaver` or `PostgresSaver`).
- **Snippet-Only Job Postings:** Some external job boards block full-page scraping behind client-side rendering, so match scoring occasionally relies on search snippet metadata rather than full job descriptions.

---

## AI-Assisted Development & Code Fixes

AI coding assistants were used to accelerate boilerplate scaffolding, Tailwind styling iterations, and test generation, with manual architectural review and targeted fixes applied across the codebase:

1. **Exposing Full MCP Tracker Controls (`TrackerPanel.tsx` & `main.py`):** Initial AI-generated frontend code rendered a read-only list of saved jobs and omitted the `skill_gap_plans` table entirely. Added `PATCH /api/tracker/{id}`, `DELETE /api/tracker/{id}`, and `DELETE /api/tracker/gaps/{id}` endpoints in FastAPI, and wired interactive status dropdowns, job deletion (`✕`), priority-sorted skill-gap completion (`✓ Done`), and CSV/Markdown exports in `TrackerPanel.tsx`.
2. **Optional Field Auto-Inference (`nodes.py` & `test_evals.py`):** Initial routing logic halted the pipeline (`ask_clarification`) whenever `target_role` or `location` was left blank. Updated `route_after_parse` to infer fallback roles directly from the parsed resume and default location to `Remote`, then updated `tests/test_evals.py` to verify the non-blocking flow.
3. **LLM SDK & Runtime Compatibility:** Migrated deprecated SDK usage to Python 3.11+ with `google-genai` (`gemini-3.5-flash-lite`) and configured live Tavily search (`JOB_SEARCH_PROVIDER=tavily`).

---

## Local Setup

### 1. Backend (`backend/`)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` with your API keys:

```env
GOOGLE_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-3.5-flash-lite
JOB_SEARCH_PROVIDER=tavily
TAVILY_API_KEY=your_tavily_api_key
FRONTEND_ORIGIN=http://localhost:3000
```

Start the backend server:

```bash
uvicorn app.main:app --reload --port 8000 --workers 1
```

### 2. Frontend (`frontend/`)

```bash
cd frontend
npm install
cp .env.example .env.local
```

Ensure `frontend/.env.local` points to your backend:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

Start the frontend dev server:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Running Offline Evaluations

```bash
cd backend
pytest
```

---

## Deployment

- **Backend (Render / Railway):**
  - Root Directory: `backend`
  - Build Command: `pip install -r requirements.txt`
  - Start Command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1`
  - Environment Variables: `PYTHON_VERSION=3.11.9`, `GOOGLE_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `JOB_SEARCH_PROVIDER=tavily`, `TAVILY_API_KEY`, and `FRONTEND_ORIGIN=<your-vercel-url>`
- **Frontend (Vercel):**
  - Root Directory: `frontend`
  - Environment Variable: `NEXT_PUBLIC_API_URL=<your-render-url>`

```

```
