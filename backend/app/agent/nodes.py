"""LangGraph nodes. Every LLM call goes through `structured()` (Pydantic-validated, retried)."""
import asyncio
import json
import os
import sys
from typing import Any, TypedDict

from langchain_anthropic import ChatAnthropic
from langgraph.types import interrupt

from app.agent import guardrails as g
from app.agent.schemas import (ApplicationPlan, JobEvaluation, JobMatch, PlanItem,
                               RefinedQuery, SkillGap, UserProfile)
from app.tools import job_search


class AgentState(TypedDict, total=False):
    resume_text: str
    prefs: dict            # {"target_role": str|None, "location": str|None}
    profile: dict
    injection_flags: list
    query: str
    queries: list
    attempt: int
    seen_ids: list
    pending_jobs: list
    matches: list          # every evaluated job (JobMatch dicts)
    shortlist: list
    plan: dict
    approved: bool
    approved_ids: list
    saved: list


# ---------------------------------------------------------------- LLM helper
from langchain_google_genai import ChatGoogleGenerativeAI

def get_llm() -> ChatGoogleGenerativeAI:
    return ChatGoogleGenerativeAI(
        model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
        max_output_tokens=2500,
    )


async def structured(schema, system: str, user: str, retries: int = 1):
    """Call the LLM and force output into `schema`; retry once on invalid output."""
    model = get_llm().with_structured_output(schema)
    last: Exception | None = None
    for _ in range(retries + 1):
        try:
            return await model.ainvoke([("system", f"{system}\n\n{g.SYSTEM_GUARD}"), ("human", user)])
        except Exception as e:  # noqa: BLE001 - validation / transient API errors
            last = e
    raise RuntimeError(f"Structured output failed for {schema.__name__}: {last}")


# ---------------------------------------------------------------- nodes
async def parse_profile(state: AgentState) -> dict:
    text, flags = g.sanitize(state["resume_text"], g.MAX_RESUME_CHARS)
    profile: UserProfile = await structured(
        UserProfile,
        "Extract a structured candidate profile from the resume. Only use facts present in "
        "the resume. Always infer 1-3 realistic target_roles based on the candidate's "
        "projects, experience, and skills if not explicitly stated. "
        "Leave location null if not stated.",
        g.wrap("resume_data", text),
    )
    prefs = state.get("prefs") or {}
    if prefs.get("target_role"):
        profile.target_roles = [prefs["target_role"], *profile.target_roles]
    elif not profile.target_roles:
        top_skill = profile.skills[0] if profile.skills else "Software"
        profile.target_roles = [f"{top_skill} Developer"]

    if prefs.get("location"):
        profile.location = prefs["location"]
    elif not profile.location:
        profile.location = "Remote"

    return {"profile": profile.model_dump(), "injection_flags": flags, "attempt": 0,
            "queries": [], "seen_ids": [], "matches": []}


def route_after_parse(state: AgentState) -> str:
    return "search_jobs"


def ask_clarification(state: AgentState) -> dict:
    profile = dict(state["profile"])
    missing = UserProfile(**profile).missing_fields()
    answer = interrupt({"type": "clarification", "missing": missing,
                        "question": "I need a bit more to search well. What role are you "
                                    "targeting and where?"})
    if answer.get("target_role"):
        profile["target_roles"] = [answer["target_role"]]
    if answer.get("location"):
        profile["location"] = answer["location"]
    return {"profile": profile}


async def _build_query(profile: UserProfile, attempt: int, prior: list[str], matches: list[dict]) -> str:
    role = profile.target_roles[0]
    if attempt == 0:
        return f"{role} {profile.location or ''}".strip()
    try:
        gaps = sorted({s for m in matches for s in m["missing_skills"]})[:8]
        r: RefinedQuery = await structured(
            RefinedQuery,
            "Previous job searches returned too few strong matches. Write ONE new short job "
            "search query (<= 8 words) that is "
            + ("broader (drop niche keywords, keep core skills)." if attempt == 1
               else "aimed at an adjacent role that fits the candidate's skills.")
            + " It must differ from all previous queries.",
            json.dumps({"target_roles": profile.target_roles, "skills": profile.skills[:15],
                        "location": profile.location, "previous_queries": prior,
                        "common_missing_skills": gaps}),
        )
        if r.query.strip() and r.query not in prior:
            return r.query.strip()
    except Exception:  # noqa: BLE001 - fall through to deterministic refinement
        pass
    return (f"{role} {' '.join(profile.skills[:3])}" if attempt == 1
            else f"{' '.join(profile.skills[:2])} engineer {profile.location or ''}").strip()


async def search_jobs(state: AgentState) -> dict:
    profile = UserProfile(**state["profile"])
    attempt, prior = state.get("attempt", 0), state.get("queries", [])
    query = await _build_query(profile, attempt, prior, state.get("matches", []))
    results = await job_search.search(query, profile.location)
    seen = set(state.get("seen_ids", []))
    new = [j for j in results if j["id"] not in seen]
    return {"query": query, "queries": [*prior, query], "attempt": attempt + 1,
            "pending_jobs": new, "seen_ids": [*seen, *[j["id"] for j in new]]}


async def evaluate_and_filter(state: AgentState) -> dict:
    profile = UserProfile(**state["profile"])
    resume, _ = g.sanitize(state["resume_text"], g.MAX_RESUME_CHARS)
    sem = asyncio.Semaphore(5)

    async def score(job: dict) -> dict:
        desc, _ = g.sanitize(job.get("description", ""), g.MAX_JOB_CHARS)
        async with sem:
            try:
                ev: JobEvaluation = await structured(
                    JobEvaluation,
                    "Score how well the candidate fits the job (0-100). Be strict: 90+ only "
                    "when nearly all required skills are evidenced in the resume. List "
                    "matching_skills and missing_skills from the job's requirements.",
                    f"{g.wrap('resume_data', resume)}\n\n"
                    f"Job: {job['title']} at {job['company']}\n{g.wrap('job_listing', desc)}",
                )
            except Exception as e:  # noqa: BLE001 - fallback keeps the loop alive
                ev = JobEvaluation(match_score=0, reasoning=f"Evaluation failed: {e}"[:200])
        return JobMatch(**job, **ev.model_dump()).model_dump()

    new = await asyncio.gather(*(score(j) for j in state.get("pending_jobs", [])))
    matches = [*state.get("matches", []), *new]
    return {"matches": matches, "pending_jobs": []}


def relevant(matches: list[dict]) -> list[dict]:
    return [m for m in matches if m["match_score"] >= g.RELEVANCE_THRESHOLD]


def route_after_eval(state: AgentState) -> str:
    """Self-correction loop: too few strong matches -> refine the query (max 2 retries)."""
    if len(relevant(state.get("matches", []))) < g.MIN_RELEVANT_JOBS \
            and state.get("attempt", 0) < 1 + g.MAX_SEARCH_RETRIES:
        return "search_jobs"
    return "generate_strategy"


async def generate_strategy(state: AgentState) -> dict:
    ranked = sorted(state["matches"], key=lambda m: m["match_score"], reverse=True)
    shortlist = relevant(ranked)[:8] or ranked[:5]
    slim = [{k: m[k] for k in ("id", "title", "company", "match_score", "matching_skills",
                               "missing_skills", "reasoning")} for m in shortlist]
    try:
        plan: ApplicationPlan = await structured(
            ApplicationPlan,
            "Create a prioritized application plan. items: rank jobs (1 = apply first) with a "
            "short rationale and 2-3 concrete resume bullet tweaks per job (truthful rewording "
            "only, never invent experience). skill_gap_checklist: the most valuable missing "
            "skills across jobs, each with a concrete action. Use the given job ids.",
            json.dumps({"profile": state["profile"], "jobs": slim}),
        )
    except Exception:  # noqa: BLE001
        plan = ApplicationPlan(
            strategy_summary="Apply in order of match score.",
            items=[PlanItem(job_id=m["id"], rank=i + 1, rationale=m["reasoning"])
                   for i, m in enumerate(shortlist)],
            skill_gap_checklist=[SkillGap(skill=s, action="Build a small project using it.")
                                 for s in {x for m in shortlist for x in m["missing_skills"]}][:5])
    return {"shortlist": shortlist, "plan": plan.model_dump()}


def hitl_approval(state: AgentState) -> dict:
    """No-op: the graph is compiled with interrupt_before=['hitl_approval']."""
    return {}


def route_after_approval(state: AgentState) -> str:
    return "execute_tracker_actions" if state.get("approved") else "__end__"


def _text(res: Any) -> str:
    if isinstance(res, str):
        return res
    if isinstance(res, list):
        return "".join(p.get("text", "") if isinstance(p, dict) else str(p) for p in res)
    return str(res)


async def execute_tracker_actions(state: AgentState) -> dict:
    """Persist approved jobs through the Tracker MCP server (the consequential action)."""
    from langchain_mcp_adapters.client import MultiServerMCPClient

    client = MultiServerMCPClient({"tracker": {
        "command": sys.executable, "args": ["-m", "app.mcp_server.tracker_mcp"],
        "transport": "stdio", "env": {**os.environ},
    }})
    tools = {t.name: t for t in await client.get_tools()}
    ids = set(state.get("approved_ids") or [m["id"] for m in state["shortlist"]])
    plan = state.get("plan", {})
    notes = {i["job_id"]: i.get("rationale", "") for i in plan.get("items", [])}
    saved = []
    for m in state["shortlist"]:
        if m["id"] not in ids:
            continue
        res = await tools["save_job_to_tracker"].ainvoke({
            "title": m["title"], "company": m["company"], "url": m["url"],
            "location": m["location"], "match_score": m["match_score"],
            "matching_skills": m["matching_skills"], "missing_skills": m["missing_skills"],
            "notes": notes.get(m["id"], "")})
        saved.append(json.loads(_text(res)))
    if plan.get("skill_gap_checklist"):
        await tools["log_skill_gap_plan"].ainvoke({"items": plan["skill_gap_checklist"]})
    return {"saved": saved}
