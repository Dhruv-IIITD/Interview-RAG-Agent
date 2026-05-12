from __future__ import annotations

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import ensure_data_dirs, settings
from app.graphs.interview_graph import (
    run_analysis_graph,
    run_evaluation_graph,
    run_question_graph,
    run_report_graph,
)
from app.schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    HealthResponse,
    InterviewEvaluateRequest,
    InterviewEvaluateResponse,
    InterviewQuestionRequest,
    InterviewQuestionResponse,
    InterviewReportRequest,
    InterviewReportResponse,
    ResumeUploadResponse,
)
from app.services.resume_ingestion import ingest_resume_pdf


app = FastAPI(title="HirePrep AI FastAPI Backend", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_ORIGIN],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    ensure_data_dirs()


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok")


@app.post("/api/resume/upload", response_model=ResumeUploadResponse)
async def upload_resume(file: UploadFile = File(...)) -> ResumeUploadResponse:
    file_name = file.filename or ""
    is_pdf_name = file_name.lower().endswith(".pdf")
    is_pdf_type = (file.content_type or "").lower() in {
        "application/pdf",
        "application/x-pdf",
    }

    if not is_pdf_name and not is_pdf_type:
        raise HTTPException(status_code=400, detail="Only PDF files are allowed.")

    try:
        stored_file_name, chunks_stored = ingest_resume_pdf(file)
        return ResumeUploadResponse(
            success=True,
            fileName=stored_file_name,
            chunksStored=chunks_stored,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to upload and ingest resume: {exc}",
        ) from exc


@app.post("/api/interview/analyze", response_model=AnalyzeResponse)
async def analyze_interview(payload: AnalyzeRequest) -> AnalyzeResponse:
    job_description = payload.jobDescription.strip()
    if not job_description:
        raise HTTPException(status_code=400, detail="Job description is required.")

    interview_mode = (payload.interviewMode or "Technical").strip() or "Technical"

    try:
        return run_analysis_graph(
            job_description=job_description,
            interview_mode=interview_mode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to analyze resume and job description: {exc}",
        ) from exc


@app.post("/api/interview/question", response_model=InterviewQuestionResponse)
async def generate_interview_question(
    payload: InterviewQuestionRequest,
) -> InterviewQuestionResponse:
    job_description = payload.jobDescription.strip()
    if not job_description:
        raise HTTPException(status_code=400, detail="Job description is required.")

    interview_mode = (payload.interviewMode or "Technical").strip() or "Technical"

    try:
        return run_question_graph(
            job_description=job_description,
            interview_mode=interview_mode,
            match_report=payload.matchReport,
            previous_questions=payload.previousQuestions,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate interview question: {exc}",
        ) from exc


@app.post("/api/interview/evaluate", response_model=InterviewEvaluateResponse)
async def evaluate_interview_answer(
    payload: InterviewEvaluateRequest,
) -> InterviewEvaluateResponse:
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question is required.")

    answer = payload.answer.strip()
    if not answer:
        raise HTTPException(status_code=400, detail="Answer is required.")

    interview_mode = (payload.interviewMode or "Technical").strip() or "Technical"

    try:
        return run_evaluation_graph(
            question=question,
            expected_answer_points=payload.expectedAnswerPoints,
            answer=answer,
            interview_mode=interview_mode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to evaluate interview answer: {exc}",
        ) from exc


@app.post("/api/interview/report", response_model=InterviewReportResponse)
async def generate_final_interview_report(
    payload: InterviewReportRequest,
) -> InterviewReportResponse:
    try:
        return run_report_graph(
            match_report=payload.matchReport,
            questions=payload.questions,
            answers=payload.answers,
            evaluations=payload.evaluations,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate final interview report: {exc}",
        ) from exc


@app.exception_handler(Exception)
async def unhandled_exception_handler(_, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"detail": f"Unexpected server error: {exc}"},
    )
