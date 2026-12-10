"""Application Tracker MCP server (FastMCP, stdio). SQLite-backed.

Run standalone:  python -m app.mcp_server.tracker_mcp
The LangGraph agent launches it as a subprocess via langchain-mcp-adapters.
"""
import json
import os
import sqlite3
from contextlib import closing
from mcp.server.fastmcp import FastMCP

DB_PATH = os.getenv("TRACKER_DB", os.path.join(os.getcwd(), "tracker.db"))
STATUSES = {"saved", "applied", "interviewing", "offer", "rejected"}

mcp = FastMCP("career-tracker")


def _conn() -> sqlite3.Connection:
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    c.executescript("""
    CREATE TABLE IF NOT EXISTS applications(
        id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, company TEXT, location TEXT,
        url TEXT UNIQUE, match_score INTEGER, matching_skills TEXT, missing_skills TEXT,
        notes TEXT, status TEXT DEFAULT 'saved', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS skill_gap_plans(
        id INTEGER PRIMARY KEY AUTOINCREMENT, skill TEXT, priority TEXT, action TEXT,
        done INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    """)
    return c


def list_applications(status: str | None = None) -> list[dict]:
    with closing(_conn()) as c:
        q, args = "SELECT * FROM applications", ()
        if status:
            q, args = q + " WHERE status=?", (status,)
        rows = c.execute(q + " ORDER BY match_score DESC, id DESC", args).fetchall()
    return [dict(r) for r in rows]


def list_skill_gaps() -> list[dict]:
    with closing(_conn()) as c:
        return [dict(r) for r in c.execute("SELECT * FROM skill_gap_plans ORDER BY id DESC")]


def delete_application(application_id: int) -> bool:
    with closing(_conn()) as c:
        n = c.execute("DELETE FROM applications WHERE id=?", (application_id,)).rowcount
        c.commit()
    return n > 0


def delete_skill_gap(gap_id: int) -> bool:
    with closing(_conn()) as c:
        n = c.execute("DELETE FROM skill_gap_plans WHERE id=?", (gap_id,)).rowcount
        c.commit()
    return n > 0


@mcp.tool()
def save_job_to_tracker(title: str, company: str, url: str, location: str = "",
                        match_score: int = 0, matching_skills: list[str] | None = None,
                        missing_skills: list[str] | None = None, notes: str = "") -> str:
    """Save an approved job to the application tracker. Idempotent on URL."""
    with closing(_conn()) as c:
        c.execute(
            "INSERT OR IGNORE INTO applications(title,company,location,url,match_score,"
            "matching_skills,missing_skills,notes) VALUES(?,?,?,?,?,?,?,?)",
            (title, company, location, url, match_score, json.dumps(matching_skills or []),
             json.dumps(missing_skills or []), notes))
        c.commit()
        row = c.execute("SELECT id FROM applications WHERE url=?", (url,)).fetchone()
    return json.dumps({"ok": True, "id": row["id"], "title": title, "company": company})


@mcp.tool()
def update_application_status(application_id: int, status: str) -> str:
    """Set status to one of: saved, applied, interviewing, offer, rejected."""
    if status not in STATUSES:
        return json.dumps({"ok": False, "error": f"status must be one of {sorted(STATUSES)}"})
    with closing(_conn()) as c:
        n = c.execute("UPDATE applications SET status=? WHERE id=?", (status, application_id)).rowcount
        c.commit()
    return json.dumps({"ok": n > 0, "id": application_id, "status": status})


@mcp.tool()
def get_tracked_applications(status: str | None = None) -> str:
    """List tracked applications, optionally filtered by status."""
    return json.dumps(list_applications(status))


@mcp.tool()
def log_skill_gap_plan(items: list[dict]) -> str:
    """Store a skill-gap checklist. Each item: {skill, priority, action}."""
    with closing(_conn()) as c:
        for it in items:
            c.execute("INSERT INTO skill_gap_plans(skill,priority,action) VALUES(?,?,?)",
                      (it.get("skill", ""), it.get("priority", "medium"), it.get("action", "")))
        c.commit()
    return json.dumps({"ok": True, "logged": len(items)})


if __name__ == "__main__":
    mcp.run(transport="stdio")
