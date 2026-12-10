"""Job-search wrapper: JSearch (RapidAPI), Tavily, or a deterministic mock."""
import hashlib
import os
import asyncio
import httpx

TIMEOUT = 20


def _id(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:12]


async def _get_json(method: str, url: str, retries: int = 3, **kw) -> dict:
    last: Exception | None = None
    for i in range(retries):
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT) as c:
                r = await c.request(method, url, **kw)
                if r.status_code in (429, 500, 502, 503):
                    raise httpx.HTTPStatusError("retryable", request=r.request, response=r)
                r.raise_for_status()
                return r.json()
        except Exception as e:  # noqa: BLE001
            last = e
            await asyncio.sleep(0.8 * (2 ** i))
    raise RuntimeError(f"Job search failed after {retries} tries: {last}")


async def _jsearch(query: str, location: str | None) -> list[dict]:
    q = f"{query} in {location}" if location and location.lower() not in query.lower() else query
    data = await _get_json(
        "GET", "https://jsearch.p.rapidapi.com/search",
        params={"query": q, "num_pages": "1"},
        headers={"X-RapidAPI-Key": os.environ["JSEARCH_API_KEY"],
                 "X-RapidAPI-Host": "jsearch.p.rapidapi.com"},
    )
    out = []
    for j in data.get("data", [])[:10]:
        url = j.get("job_apply_link") or ""
        if not url:
            continue
        out.append({
            "id": _id(url), "title": j.get("job_title", ""), "company": j.get("employer_name") or "Unknown",
            "location": ", ".join(x for x in [j.get("job_city"), j.get("job_country")] if x),
            "url": url, "description": j.get("job_description", ""),
        })
    return out


async def _tavily(query: str, location: str | None) -> list[dict]:
    data = await _get_json(
        "POST", "https://api.tavily.com/search",
        json={"api_key": os.environ["TAVILY_API_KEY"], "query": f"{query} job opening apply",
              "max_results": 10, "search_depth": "basic"},
    )
    return [{"id": _id(r["url"]), "title": r.get("title", ""), "company": "Unknown",
             "location": location or "", "url": r["url"], "description": r.get("content", "")}
            for r in data.get("results", [])]


_MOCK = [
    ("Backend Engineer (Python)", "Lumen Labs", "Python, FastAPI, PostgreSQL, Docker, AWS"),
    ("AI Engineer", "Northwind AI", "LLMs, LangChain, Python, vector databases, evaluation"),
    ("Full Stack Developer", "Brightpath", "React, Next.js, TypeScript, Node.js, REST"),
    ("Machine Learning Engineer", "Quanta", "PyTorch, MLOps, Kubernetes, Python, SQL"),
    ("Software Engineer, Platform", "Helix Systems", "Go, Kubernetes, CI/CD, observability"),
    ("Data Engineer", "Rivet", "Spark, Airflow, SQL, Python, dbt"),
    ("Generative AI Developer", "Orbit", "RAG, LangGraph, FastAPI, prompt engineering, Python"),
]


async def _mock(query: str, location: str | None) -> list[dict]:
    return [{"id": _id(f"https://example.com/jobs/{i}"), "title": t, "company": c,
             "location": location or "Remote", "url": f"https://example.com/jobs/{i}",
             "description": f"{t} at {c}. Requirements: {req}. Query: {query}"}
            for i, (t, c, req) in enumerate(_MOCK)]


async def search(query: str, location: str | None = None) -> list[dict]:
    provider = os.getenv("JOB_SEARCH_PROVIDER", "mock").lower()
    if provider == "jsearch":
        return await _jsearch(query, location)
    if provider == "tavily":
        return await _tavily(query, location)
    return await _mock(query, location)
