"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import AgentTimeline from "@/components/AgentTimeline";
import ApprovalCard from "@/components/ApprovalCard";
import TrackerPanel from "@/components/TrackerPanel";
import { API, json, streamEvents } from "@/lib/api";
import type { AgentEvent, JobMatch, Plan, SkillGap, Step, Tracked } from "@/lib/types";

type Phase = "idle" | "running" | "clarify" | "approval" | "done";

export default function Home() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [flags, setFlags] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [role, setRole] = useState("");
  const [loc, setLoc] = useState("");
  const [thread, setThread] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ question: string; missing: string[] } | null>(null);
  const [approval, setApproval] = useState<{ shortlist: JobMatch[]; plan: Plan } | null>(null);
  const [tracked, setTracked] = useState<Tracked[]>([]);
  const [gaps, setGaps] = useState<SkillGap[]>([]);
  const abort = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadTracker = useCallback(async () => {
    try {
      const data = await (await fetch(`${API}/api/tracker`)).json();
      setTracked(data.applications ?? []);
      setGaps(data.skill_gaps ?? []);
    } catch {}
  }, []);
  useEffect(() => { loadTracker(); }, [loadTracker]);

  const onEvent = useCallback((e: AgentEvent) => {
    switch (e.type) {
      case "thread": setThread(e.thread_id); break;
      case "step_start":
        setSteps((s) => {
          const w = s.findIndex((x) => x.node === e.node && x.status === "waiting");
          if (w >= 0) return s.map((x, k) => (k === w ? { ...x, status: "running" } : x));
          return [...s, { key: `${e.node}-${s.length}`, node: e.node, status: "running", tools: [] }];
        }); break;
      case "step_end":
        if (e.injection_flags?.length) setFlags(e.injection_flags.length);
        setSteps((s) => {
          const i = [...s].reverse().findIndex((x) => x.node === e.node && x.status === "running");
          if (i < 0) return s;
          const idx = s.length - 1 - i;
          return s.map((x, k) => (k === idx ? { ...x, status: "done", detail: e.detail } : x));
        }); break;
      case "tool":
        setSteps((s) => s.map((x, k) => (k === s.length - 1 ? { ...x, tools: [...x.tools, e.name] } : x))); break;
      case "clarification_required":
        setSteps((s) => s.map((x) => (x.node === "ask_clarification" ? { ...x, status: "waiting" } : x)));
        setAsk({ question: e.question, missing: e.missing }); setPhase("clarify"); break;
      case "approval_required":
        setSteps((s) => [...s, { key: `hitl-${s.length}`, node: "hitl_approval", status: "waiting", tools: [] }]);
        setApproval({ shortlist: e.shortlist, plan: e.plan }); setPhase("approval"); break;
      case "done": setPhase("done"); loadTracker(); break;
      case "error": setError(e.message); setPhase("idle"); break;
    }
  }, [loadTracker]);

  const stop = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setSteps((s) => s.map((x) => (x.status === "running" ? { ...x, status: "stopped" } : x)));
    setPhase("idle");
  }, []);

  const run = useCallback(async (path: string, init: RequestInit) => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setError(null); setPhase("running");
    try {
      await streamEvents(path, init, onEvent, ctl.signal);
      setPhase((p) => (p === "running" ? "idle" : p));
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        stop();
      } else {
        setError((err as Error).message);
        setPhase("idle");
      }
    }
  }, [onEvent, stop]);

  const start = () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("resume", file); fd.append("target_role", role); fd.append("location", loc);
    setSteps([]); setApproval(null); setAsk(null); setFlags(0);
    run("/api/runs", { method: "POST", body: fd });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) setFile(dropped);
  };

  const busy = phase === "running";
  const input =
    "w-full rounded-xl border border-line bg-[#FFFDF9] px-3.5 py-2.5 text-sm transition focus:border-sky focus:outline-none";

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#F5EFE6] via-paper to-paper">
      {/* Warm Top Bar */}
      <nav className="border-b border-line/80 bg-[#FFFDF9]/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky font-display text-sm font-bold text-white shadow-sm">
              CP
            </span>
            <span className="font-display text-base font-semibold tracking-tight">CareerPilot AI</span>
          </div>
          <div className="hidden items-center gap-2 text-xs text-ink/70 sm:flex">
            <span className="rounded-full border border-line bg-paper px-2.5 py-1 font-medium">
              LangGraph Agent
            </span>
            <span className="rounded-full border border-line bg-paper px-2.5 py-1 font-medium">
              Human-in-the-Loop
            </span>
            <span className="rounded-full bg-sky2 px-2.5 py-1 font-medium text-sky">
              MCP SQLite Tracker
            </span>
          </div>
        </div>
      </nav>

      <main className="mx-auto grid max-w-6xl gap-8 px-5 py-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-8">
          <header className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-sky">
              Autonomous Career Co-Pilot
            </p>
            <h1 className="font-display text-4xl font-bold tracking-tight text-ink sm:text-[42px] sm:leading-[1.12]">
              Find roles that actually fit your resume.
            </h1>
            <p className="max-w-prose text-[15px] leading-relaxed text-ink/75">
              Drop your resume below. The agent extracts your skills, searches live listings,
              scores every match, and builds a tailored roadmap—saving nothing until you approve.
            </p>
          </header>

          <section
            className="space-y-5 rounded-2xl border border-line bg-[#FFFDF9] p-6 shadow-[0_8px_30px_rgba(30,25,22,0.04)]"
            aria-label="Start a search"
          >
            {/* Styled Drag & Drop Resume Upload */}
            <div>
              <span className="mb-1.5 block text-sm font-medium text-ink">
                Resume <span className="font-normal text-ink/55">(PDF, DOCX, or TXT)</span>
              </span>
              <div
                onClick={() => !busy && fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); if (!busy) setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
                  dragging
                    ? "border-sky bg-sky2/60"
                    : file
                    ? "border-good/50 bg-emerald-50/40"
                    : "border-line bg-paper/60 hover:border-sky/60 hover:bg-sky2/25"
                } ${busy ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt"
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  disabled={busy}
                />
                {file ? (
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-good">✓ {file.name}</p>
                    <p className="text-xs text-ink/60">Click or drop another file to replace</p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-ink">
                      Click to browse or drag & drop your resume here
                    </p>
                    <p className="text-xs text-ink/55">Max 5 MB • Parsed locally before matching</p>
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Target role <span className="font-normal text-ink/50">(optional)</span>
                <input
                  className={`${input} mt-1.5`}
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Auto-inferred from resume if blank"
                  disabled={busy}
                />
              </label>
              <label className="text-sm font-medium">
                Location <span className="font-normal text-ink/50">(optional)</span>
                <input
                  className={`${input} mt-1.5`}
                  value={loc}
                  onChange={(e) => setLoc(e.target.value)}
                  placeholder="Bengaluru, Delhi, or Remote"
                  disabled={busy}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={start}
                disabled={!file || busy}
                className="rounded-xl bg-sky px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE4D2A] disabled:opacity-40"
              >
                {busy ? "Agent is searching..." : "Find matching jobs"}
              </button>
              {busy && (
                <button
                  onClick={stop}
                  className="rounded-xl border border-bad/40 bg-red-50/60 px-4 py-2.5 text-sm font-medium text-bad transition hover:bg-red-50"
                >
                  Stop run
                </button>
              )}
            </div>

            {error && (
              <p role="alert" className="rounded-xl border border-bad/30 bg-red-50 px-3.5 py-2.5 text-sm text-bad">
                {error}
              </p>
            )}
            {flags > 0 && (
              <p className="rounded-xl border border-warn/30 bg-amber-50 px-3.5 py-2.5 text-sm text-warn">
                Your resume contains text that looks like instructions to an AI. It was treated as plain data and ignored.
              </p>
            )}
          </section>

          {phase === "clarify" && ask && (
            <ClarifyForm ask={ask} onSubmit={(v) => thread && run(`/api/runs/${thread}/clarify`, json(v))} />
          )}

          {phase === "approval" && approval && (
            <ApprovalCard
              {...approval}
              onDecide={(ok, ids) => {
                setApproval(null);
                thread && run(`/api/runs/${thread}/decision`, json({ approved: ok, job_ids: ids }));
              }}
            />
          )}

          {phase === "done" && (
            <div className="rounded-2xl border border-good/30 bg-emerald-50/70 px-4 py-3.5 text-sm font-medium text-good">
              ✓ Saved to your MCP tracker. You can update statuses or export your plan on the right.
            </div>
          )}
        </div>

        <aside className="space-y-6 lg:sticky lg:top-8 lg:self-start">
          <section
            aria-labelledby="feed-h"
            className="rounded-2xl border border-line bg-[#FFFDF9] p-5 shadow-[0_8px_30px_rgba(30,25,22,0.04)]"
          >
            <h2 id="feed-h" className="mb-3 font-display text-lg font-semibold">
              What the agent is doing
            </h2>
            {steps.length ? (
              <AgentTimeline steps={steps} />
            ) : (
              <p className="text-sm leading-relaxed text-ink/60">
                Upload a resume and start a run to watch live LangGraph steps and MCP tool calls stream here.
              </p>
            )}
          </section>

          <div className="rounded-2xl border border-line bg-[#FFFDF9] p-5 shadow-[0_8px_30px_rgba(30,25,22,0.04)]">
            <TrackerPanel rows={tracked} gaps={gaps} onRefresh={loadTracker} />
          </div>
        </aside>
      </main>
    </div>
  );
}

function ClarifyForm({
  ask,
  onSubmit,
}: {
  ask: { question: string; missing: string[] };
  onSubmit: (v: { target_role?: string; location?: string }) => void;
}) {
  const [v, setV] = useState<{ target_role?: string; location?: string }>({});
  return (
    <section className="rounded-2xl border-2 border-warn bg-[#FFFDF9] p-6 shadow-sm" aria-labelledby="clar-h">
      <h2 id="clar-h" className="font-display text-lg font-semibold">{ask.question}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {ask.missing.includes("target_role") && (
          <input
            className="rounded-xl border border-line bg-white px-3.5 py-2 text-sm"
            placeholder="Target role"
            onChange={(e) => setV({ ...v, target_role: e.target.value })}
          />
        )}
        {ask.missing.includes("location") && (
          <input
            className="rounded-xl border border-line bg-white px-3.5 py-2 text-sm"
            placeholder="Location"
            onChange={(e) => setV({ ...v, location: e.target.value })}
          />
        )}
      </div>
      <button
        onClick={() => onSubmit(v)}
        className="mt-4 rounded-xl bg-sky px-4 py-2 text-sm font-semibold text-white hover:bg-[#AE4D2A]"
      >
        Continue search
      </button>
    </section>
  );
}