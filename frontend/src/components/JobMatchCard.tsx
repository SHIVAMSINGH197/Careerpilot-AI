import type { JobMatch } from "@/lib/types";

export default function JobMatchCard({
  job, rank, checked, onToggle, tweaks,
}: { job: JobMatch; rank?: number; checked: boolean; onToggle: () => void; tweaks?: string[] }) {
  const tone = job.match_score >= 80 ? "text-good" : job.match_score >= 65 ? "text-sky" : "text-warn";
  return (
    <li className={`rounded-lg border p-4 ${checked ? "border-sky bg-white" : "border-line bg-white/60"}`}>
      <div className="flex items-start gap-3">
        <input type="checkbox" className="mt-1.5 h-4 w-4 accent-sky" checked={checked} onChange={onToggle}
               aria-label={`Include ${job.title} at ${job.company}`} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <a href={job.url} target="_blank" rel="noreferrer" className="font-display text-lg font-semibold hover:underline">
              {rank ? `${rank}. ` : ""}{job.title}
            </a>
            <span className={`shrink-0 font-display text-2xl font-bold ${tone}`}>{job.match_score}%</span>
          </div>
          <p className="text-sm text-ink/70">{job.company}{job.location ? `, ${job.location}` : ""}</p>
          <p className="mt-2 text-sm">{job.reasoning}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {job.matching_skills.map((s) => <span key={s} className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-good">{s}</span>)}
            {job.missing_skills.map((s) => <span key={s} className="rounded bg-amber-50 px-2 py-0.5 text-xs text-warn">missing: {s}</span>)}
          </div>
          {tweaks && tweaks.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink/80">
              {tweaks.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          )}
        </div>
      </div>
    </li>
  );
}
