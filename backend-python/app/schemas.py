from __future__ import annotations

from typing import Any, Dict, List, Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


class ResumeUploadResponse(BaseModel):
    success: bool = True
    fileName: str
    chunksStored: int


class AnalyzeRequest(BaseModel):
    jobDescription: str = Field(..., description="Target job description text")
    interviewMode: str = Field(default="Technical")


class AnalyzeResponse(BaseModel):
    matchScore: int
    matchedSkills: List[str]
    missingSkills: List[str]
    strongProjects: List[str]
    weakAreas: List[str]
    suggestedInterviewTopics: List[str]


class InterviewQuestionRequest(BaseModel):
    jobDescription: str = Field(..., description="Target job description text")
    interviewMode: str = Field(default="Technical")
    matchReport: Dict[str, Any] = Field(default_factory=dict)
    previousQuestions: List[str] = Field(default_factory=list)


class InterviewQuestionResponse(BaseModel):
    question: str
    category: str
    difficulty: Literal["easy", "medium", "hard"]
    expectedAnswerPoints: List[str]


class InterviewEvaluateRequest(BaseModel):
    question: str = Field(..., description="Current interview question")
    expectedAnswerPoints: List[str] = Field(default_factory=list)
    answer: str = Field(..., description="Candidate answer")
    interviewMode: str = Field(default="Technical")


class InterviewEvaluateResponse(BaseModel):
    score: int = Field(..., ge=0, le=10)
    goodPoints: List[str]
    missingPoints: List[str]
    improvedAnswer: str
    followUpQuestion: str


class InterviewReportRequest(BaseModel):
    matchReport: Dict[str, Any] = Field(default_factory=dict)
    questions: List[str] = Field(default_factory=list)
    answers: List[str] = Field(default_factory=list)
    evaluations: List[Dict[str, Any]] = Field(default_factory=list)


class InterviewReportResponse(BaseModel):
    overallReadinessScore: int = Field(..., ge=0, le=100)
    strengths: List[str]
    weaknesses: List[str]
    recommendedPreparation: List[str]
    finalAdvice: str
