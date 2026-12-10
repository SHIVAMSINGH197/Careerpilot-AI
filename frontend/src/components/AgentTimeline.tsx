import type { Step } from "@/lib/types";

const LABEL: Record<string, string> = {
  parse_profile: "Reading your resume",
  ask_clarification: "Asking you a question",
  search_jobs: "Searching jobs",
  evaluate_and_filter: "Scoring matches against your resume",
  generate_strategy: "Building your application plan",
  hitl_approval: "Waiting for your approval",
  execute_tracker_actions: "Saving approved jobs to your tracker",
};

export default function AgentTimeline({ steps }: { steps: Step[] }) {
  if (!steps.length) return null;
  let searches = 0;
  return (
    <ol className="relative ml-3 border-l-2 border-line" aria-label="Agent progress" aria-live="polite">
      {steps.map((s) => {
        if (s.node === "search_jobs") searches++;
        const label = LABEL[s.node] ?? s.node;
        const dot =
          s.status === "running" ? "bg-sky waypoint-live"
          : s.status === "waiting" ? "bg-warn"
          : s.status === "stopped" ? "bg-bad" : "bg-good";
        return (
          <li key={s.key} className="relative pb-5 pl-6 last:pb-0">
            <span className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ring-4 ring-paper ${dot}`} />
            <p className="text-sm font-medium">
              {label}
              {s.node === "search_jobs" && searches > 1 && <span className="ml-2 font-normal text-sky">refined, attempt {searches}</span>}
              {s.status === "stopped" && <span className="ml-2 font-normal text-bad">stopped</span>}
            </p>
            {s.detail && <p className="text-sm text-ink/70">{s.detail}</p>}
            {s.tools.map((t, i) => (
              <p key={i} className="mt-1 inline-block rounded bg-sky2 px-2 py-0.5 text-xs text-sky">MCP tool: {t}</p>
            ))}
          </li>
        );
      })}
    </ol>
  );
}
