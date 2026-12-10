"use client";
import { useState } from "react";
import type { JobMatch, Plan } from "@/lib/types";
import JobMatchCard from "./JobMatchCard";

export default function ApprovalCard({
  shortlist, plan, onDecide,
}: { shortlist: JobMatch[]; plan: Plan; onDecide: (approved: boolean, ids: string[]) => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set(shortlist.map((j) => j.id)));
  const byId = Object.fromEntries(plan.items.map((i) => [i.job_id, i]));
  const ordered = [...shortlist].sort((a, b) => (byId[a.id]?.rank ?? 99) - (byId[b.id]?.rank ?? 99));
  const toggle = (id: string) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <section
      className="rounded-2xl border-2 border-sky bg-[#FFFDF9] p-6 shadow-[0_8px_30px_rgba(30,25,22,0.04)]"
      aria-labelledby="approve-h"
    >
      <h2 id="approve-h" className="font-display text-xl font-semibold">Review before anything is saved</h2>
      <p className="mt-1 max-w-prose text-sm text-ink/75">{plan.strategy_summary}</p>

      <ul className="mt-4 space-y-3">
        {ordered.map((j) => (
          <JobMatchCard key={j.id} job={j} rank={byId[j.id]?.rank} checked={sel.has(j.id)}
                        onToggle={() => toggle(j.id)} tweaks={byId[j.id]?.resume_tweaks} />
        ))}
      </ul>

      {plan.skill_gap_checklist.length > 0 && (
        <div className="mt-5 rounded-xl border border-line bg-paper/70 p-4">
          <h3 className="font-display text-sm font-semibold">Skill gaps to close</h3>
          <ul className="mt-2 space-y-1.5 text-sm">
            {plan.skill_gap_checklist.map((g, i) => (
              <li key={i}><span className="font-medium">{g.skill}</span> ({g.priority}): {g.action}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 flex gap-3">
        <button
          disabled={!sel.size}
          onClick={() => onDecide(true, [...sel])}
          className="rounded-xl bg-sky px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE4D2A] disabled:opacity-40"
        >
          Save {sel.size} {sel.size === 1 ? "job" : "jobs"} to tracker
        </button>
        <button
          onClick={() => onDecide(false, [])}
          className="rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-medium transition hover:bg-paper"
        >
          Discard
        </button>
      </div>
    </section>
  );
}