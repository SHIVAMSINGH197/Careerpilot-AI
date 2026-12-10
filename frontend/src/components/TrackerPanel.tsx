"use client";
import { API } from "@/lib/api";
import type { SkillGap, Tracked } from "@/lib/types";

const STATUSES = ["saved", "applied", "interviewing", "offer", "rejected"];

const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

const PRIORITY_BADGE: Record<string, string> = {
  high: "bg-red-50 text-red-700 border border-red-200",
  medium: "bg-amber-50 text-amber-700 border border-amber-200",
  low: "bg-sky-50 text-sky-700 border border-sky-200",
};

export default function TrackerPanel({
  rows,
  gaps = [],
  onRefresh,
}: {
  rows: Tracked[];
  gaps?: SkillGap[];
  onRefresh?: () => void;
}) {
  const changeStatus = async (id: number, status: string) => {
    await fetch(`${API}/api/tracker/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    onRefresh?.();
  };

  const deleteJob = async (id: number) => {
    await fetch(`${API}/api/tracker/${id}`, { method: "DELETE" });
    onRefresh?.();
  };

  const completeGap = async (id: number) => {
    await fetch(`${API}/api/tracker/gaps/${id}`, { method: "DELETE" });
    onRefresh?.();
  };

  const sortedGaps = [...gaps].sort(
    (a, b) =>
      (PRIORITY_ORDER[a.priority?.toLowerCase()] ?? 3) -
      (PRIORITY_ORDER[b.priority?.toLowerCase()] ?? 3)
  );

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCSV = () => {
    const header = "Title,Company,Match Score,Status,URL\n";
    const body = rows
      .map((r) =>
        [r.title, r.company, `${r.match_score}%`, r.status, r.url ?? ""]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(",")
      )
      .join("\n");
    downloadFile(header + body, "careerpilot-tracker.csv", "text/csv;charset=utf-8;");
  };

  const exportMarkdown = () => {
    const jobsMd = rows
      .map(
        (r) =>
          `- **${r.title}** @ ${r.company} — **${r.match_score}%** (${r.status})${
            r.url ? ` — [Job Link](${r.url})` : ""
          }`
      )
      .join("\n");
    const gapsMd = sortedGaps.length
      ? "\n\n## Skill-Gap Roadmap\n" +
        sortedGaps
          .map((g) => `- **[${g.priority.toUpperCase()}] ${g.skill}**: ${g.action}`)
          .join("\n")
      : "";
    downloadFile(
      `# CareerPilot AI — Job Application Plan\n\n## Saved Roles\n${jobsMd}${gapsMd}\n`,
      "careerpilot-plan.md",
      "text/markdown;charset=utf-8;"
    );
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="tracker-h">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="tracker-h" className="font-display text-lg font-semibold">Your tracker</h2>
          {rows.length > 0 && (
            <div className="flex gap-1.5 text-xs">
              <button
                onClick={exportCSV}
                className="rounded border border-line bg-white px-2 py-1 font-medium hover:bg-paper"
              >
                CSV
              </button>
              <button
                onClick={exportMarkdown}
                className="rounded border border-line bg-white px-2 py-1 font-medium hover:bg-paper"
              >
                .MD
              </button>
            </div>
          )}
        </div>

        {!rows.length ? (
          <p className="text-sm text-ink/60">Nothing saved yet. Approved jobs appear here.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
            {rows.map((r, idx) => (
              <li key={r.id ?? idx} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  {r.url ? (
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate font-medium text-sky hover:underline"
                    >
                      {r.title}
                    </a>
                  ) : (
                    <p className="truncate font-medium">{r.title}</p>
                  )}
                  <p className="truncate text-xs text-ink/65">{r.company}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-semibold">{r.match_score}%</span>
                    <select
                      aria-label={`Status for ${r.title}`}
                      value={r.status}
                      onChange={(e) => changeStatus(r.id, e.target.value)}
                      className="rounded border border-line bg-paper/70 px-1.5 py-0.5 text-xs capitalize"
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    onClick={() => deleteJob(r.id)}
                    title="Remove job"
                    aria-label={`Remove ${r.title}`}
                    className="rounded-lg p-1.5 text-xs text-ink/40 transition hover:bg-red-50 hover:text-bad"
                  >
                    ✕
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {sortedGaps.length > 0 && (
        <section aria-labelledby="gaps-h">
          <h3 id="gaps-h" className="mb-2 font-display text-base font-semibold">Skill-gap roadmap</h3>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white text-xs">
            {sortedGaps.map((g, i) => {
              const key = g.priority?.toLowerCase() ?? "medium";
              const badge = PRIORITY_BADGE[key] ?? PRIORITY_BADGE.medium;
              return (
                <li key={g.id ?? i} className="space-y-1.5 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{g.skill}</span>
                    <div className="flex items-center gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${badge}`}>
                        {g.priority}
                      </span>
                      <button
                        onClick={() => completeGap(g.id)}
                        title="Mark done and remove"
                        aria-label={`Complete and remove ${g.skill}`}
                        className="rounded border border-line bg-paper/70 px-1.5 py-0.5 text-[11px] font-medium text-ink/60 transition hover:border-good/40 hover:bg-emerald-50 hover:text-good"
                      >
                        ✓ Done
                      </button>
                    </div>
                  </div>
                  <p className="leading-relaxed text-ink/75">{g.action}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}