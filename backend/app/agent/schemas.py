"""Pydantic models shared by the graph, the API and the tests."""
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


class UserProfile(BaseModel):
    name: Optional[str] = None
    skills: list[str] = Field(default_factory=list)
    years_experience: Optional[float] = None
    seniority: Optional[str] = None
    target_roles: list[str] = Field(default_factory=list)
    location: Optional[str] = None
    summary: str = ""

    def missing_fields(self) -> list[str]:
        missing = []
        if not self.target_roles:
            missing.append("target_role")
        if not (self.location or "").strip():
            missing.append("location")
        return missing


class JobListing(BaseModel):
    id: str
    title: str
    company: str = "Unknown"
    location: str = ""
    url: str
    description: str = ""


class JobEvaluation(BaseModel):
    """What the LLM must return for each listing."""
    match_score: int = Field(ge=0, le=100)
    matching_skills: list[str] = Field(default_factory=list)
    missing_skills: list[str] = Field(default_factory=list)
    reasoning: str = ""

    @field_validator("match_score", mode="before")
    @classmethod
    def _clamp(cls, v):
        try:
            return max(0, min(100, int(round(float(v)))))
        except (TypeError, ValueError):
            return 0


class JobMatch(JobListing, JobEvaluation):
    """A listing joined with its evaluation."""


class PlanItem(BaseModel):
    job_id: str
    rank: int
    rationale: str
    resume_tweaks: list[str] = Field(default_factory=list)


class SkillGap(BaseModel):
    skill: str
    priority: Literal["high", "medium", "low"] = "medium"
    action: str


class ApplicationPlan(BaseModel):
    strategy_summary: str
    items: list[PlanItem]
    skill_gap_checklist: list[SkillGap] = Field(default_factory=list)


class RefinedQuery(BaseModel):
    query: str
    rationale: str = ""
