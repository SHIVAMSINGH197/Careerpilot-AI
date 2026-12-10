export type JobMatch = {
  id: string; title: string; company: string; location: string; url: string;
  match_score: number; matching_skills: string[]; missing_skills: string[]; reasoning: string;
};
export type Plan = {
  strategy_summary: string;
  items: { job_id: string; rank: number; rationale: string; resume_tweaks: string[] }[];
  skill_gap_checklist: { skill: string; priority: string; action: string }[];
};
export type Step = {
  key: string; node: string; status: "running" | "done" | "waiting" | "stopped";
  detail?: string; tools: string[];
};
export type Tracked = {
  id: number; title: string; company: string; url: string; match_score: number; status: string;
  missing_skills: string; created_at: string;
};
export type SkillGap = {
  id: number;
  skill: string;
  priority: string;
  action: string;
  done: number;
  created_at: string;
};
export type AgentEvent =
  | { type: "thread"; thread_id: string }
  | { type: "step_start"; node: string }
  | { type: "step_end"; node: string; detail?: string; injection_flags?: string[] }
  | { type: "tool"; name: string }
  | { type: "clarification_required"; thread_id: string; question: string; missing: string[] }
  | { type: "approval_required"; thread_id: string; shortlist: JobMatch[]; plan: Plan }
  | { type: "done"; saved: unknown[]; approved: boolean | null }
  | { type: "error"; message: string };
