"""FastAPI app: SSE streaming of LangGraph events, HITL resume endpoints, tracker API."""
import io
import json
import os
import uuid
from typing import Any

from dotenv import load_dotenv

load_dotenv()

from app.mcp_server.tracker_mcp import (  # noqa: E402
    STATUSES,
    delete_application,
    delete_skill_gap,
    list_applications,
    list_skill_gaps,
    update_application_status,
)

from fastapi import FastAPI, File, Form, HTTPException, UploadFile  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import StreamingResponse  # noqa: E402
from langgraph.errors import GraphRecursionError  # noqa: E402
from langgraph.types import Command  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from app.agent.graph import NODE_NAMES, build_graph  # noqa: E402
from app.agent.guardrails import RECURSION_LIMIT  # noqa: E402
from app.mcp_server.tracker_mcp import list_applications, list_skill_gaps  # noqa: E402

app = FastAPI(title="CareerPilot AI")
app.add_middleware(CORSMiddleware, allow_origins=[os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")],
                   allow_methods=["*"], allow_headers=["*"])
graph = build_graph()
MAX_UPLOAD = 5 * 1024 * 1024


def sse(event: str, data: Any) -> str:
    return f"data: {json.dumps({'type': event, **data}, default=str)}\n\n"


def extract_text(filename: str, raw: bytes) -> str:
    name = filename.lower()
    if name.endswith(".pdf"):
        from pypdf import PdfReader
        return "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(raw)).pages)
    if name.endswith(".docx"):
        import docx
        return "\n".join(p.text for p in docx.Document(io.BytesIO(raw)).paragraphs)
    if name.endswith((".txt", ".md")):
        return raw.decode("utf-8", errors="ignore")
    raise HTTPException(415, "Upload a PDF, DOCX or TXT resume.")


def summarize(node: str, out: dict | None) -> dict:
    out = out or {}
    if node == "parse_profile":
        p = out.get("profile", {})
        return {"detail": f"{len(p.get('skills', []))} skills found", "profile": p,
                "injection_flags": out.get("injection_flags", [])}
    if node == "search_jobs":
        return {"detail": f"“{out.get('query')}” → {len(out.get('pending_jobs', []))} new listings",
                "attempt": out.get("attempt")}
    if node == "evaluate_and_filter":
        ms = out.get("matches", [])
        good = sum(1 for m in ms if m["match_score"] >= 65)
        return {"detail": f"{good} of {len(ms)} listings score 65+"}
    if node == "generate_strategy":
        return {"detail": f"{len(out.get('shortlist', []))} jobs shortlisted"}
    if node == "execute_tracker_actions":
        return {"detail": f"{len(out.get('saved', []))} jobs saved via MCP"}
    return {}


async def run_stream(graph_input: Any, thread_id: str, update: dict | None = None):
    config = {"configurable": {"thread_id": thread_id}, "recursion_limit": RECURSION_LIMIT}
    yield sse("thread", {"thread_id": thread_id})
    try:
        if update:
            await graph.aupdate_state(config, update)
        async for ev in graph.astream_events(graph_input, config, version="v2"):
            kind, name = ev["event"], ev["name"]
            is_node = name in NODE_NAMES and ev.get("metadata", {}).get("langgraph_node") == name
            if kind == "on_chain_start" and is_node:
                yield sse("step_start", {"node": name})
            elif kind == "on_chain_end" and is_node:
                out = ev["data"].get("output")
                yield sse("step_end", {"node": name, **summarize(name, out if isinstance(out, dict) else None)})
            elif kind == "on_tool_start":
                yield sse("tool", {"name": name, "input": ev["data"].get("input")})

        state = await graph.aget_state(config)
        for task in state.tasks:
            for it in task.interrupts:
                yield sse("clarification_required", {"thread_id": thread_id, **it.value})
                return
        if state.next == ("hitl_approval",):
            v = state.values
            yield sse("approval_required", {"thread_id": thread_id, "shortlist": v["shortlist"],
                                            "plan": v["plan"], "query": v.get("query")})
            return
        yield sse("done", {"saved": state.values.get("saved", []),
                           "approved": state.values.get("approved")})
    except GraphRecursionError:
        yield sse("error", {"message": f"Stopped: step limit ({RECURSION_LIMIT}) reached."})
    except Exception as e:  # noqa: BLE001
        yield sse("error", {"message": str(e)[:300]})


def stream_response(gen) -> StreamingResponse:
    return StreamingResponse(gen, media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/runs")
async def start_run(resume: UploadFile = File(...), target_role: str = Form(""), location: str = Form("")):
    raw = await resume.read()
    if len(raw) > MAX_UPLOAD:
        raise HTTPException(413, "Resume must be under 5 MB.")
    text = extract_text(resume.filename or "", raw).strip()
    if len(text) < 50:
        raise HTTPException(422, "Couldn't read text from that file (scanned PDF?).")
    tid = uuid.uuid4().hex
    state = {"resume_text": text, "prefs": {"target_role": target_role.strip() or None,
                                            "location": location.strip() or None}}
    return stream_response(run_stream(state, tid))


class Clarification(BaseModel):
    target_role: str | None = None
    location: str | None = None


@app.post("/api/runs/{thread_id}/clarify")
async def clarify(thread_id: str, body: Clarification):
    return stream_response(run_stream(Command(resume=body.model_dump()), thread_id))


class Decision(BaseModel):
    approved: bool
    job_ids: list[str] | None = None


@app.post("/api/runs/{thread_id}/decision")
async def decide(thread_id: str, body: Decision):
    update = {"approved": body.approved, "approved_ids": body.job_ids or []}
    return stream_response(run_stream(None, thread_id, update=update))


@app.get("/api/tracker")
async def tracker():
    return {"applications": list_applications(), "skill_gaps": list_skill_gaps()}


@app.get("/api/health")
async def health():
    return {"ok": True}


from app.mcp_server.tracker_mcp import (  # noqa: E402
    STATUSES,
    list_applications,
    list_skill_gaps,
    update_application_status,
)

class StatusUpdate(BaseModel):
    status: str


@app.patch("/api/tracker/{application_id}")
async def patch_tracker_status(application_id: int, body: StatusUpdate):
    if body.status not in STATUSES:
        raise HTTPException(400, f"Status must be one of {sorted(STATUSES)}")
    res = json.loads(update_application_status(application_id, body.status))
    if not res.get("ok"):
        raise HTTPException(404, "Application not found")
    return res


@app.delete("/api/tracker/{application_id}")
async def remove_tracker_application(application_id: int):
    if not delete_application(application_id):
        raise HTTPException(404, "Application not found")
    return {"ok": True, "id": application_id}


@app.delete("/api/tracker/gaps/{gap_id}")
async def remove_skill_gap(gap_id: int):
    if not delete_skill_gap(gap_id):
        raise HTTPException(404, "Skill gap item not found")
    return {"ok": True, "id": gap_id}