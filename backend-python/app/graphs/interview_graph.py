from __future__ import annotations

import re
from typing import Any, Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

from app.config import settings
from app.schemas import (
    AnalyzeResponse,
    InterviewEvaluateResponse,
    InterviewQuestionResponse,
    InterviewReportResponse,
)
from app.services.llm import get_chat_model
from app.services.prompts import (
    build_analyze_prompt,
    build_evaluation_prompt,
    build_question_prompt,
    build_report_prompt,
)
from app.services.vector_store import retrieve_resume_chunks


class AnalyzeState(TypedDict):
    job_description: str
    interview_mode: str
    report: dict


class QuestionState(TypedDict):
    job_description: str
    interview_mode: str
    match_report: dict[str, Any]
    previous_questions: list[str]
    result: dict


class EvaluateState(TypedDict):
    question: str
    expected_answer_points: list[str]
    answer: str
    interview_mode: str
    result: dict


class ReportState(TypedDict):
    match_report: dict[str, Any]
    questions: list[str]
    answers: list[str]
    evaluations: list[dict[str, Any]]
    result: dict


class AnalyzeReportSchema(BaseModel):
    matchScore: int = Field(ge=0, le=100)
    matchedSkills: list[str]
    missingSkills: list[str]
    strongProjects: list[str]
    weakAreas: list[str]
    suggestedInterviewTopics: list[str]


class QuestionSchema(BaseModel):
    question: str
    category: str
    difficulty: Literal["easy", "medium", "hard"]
    expectedAnswerPoints: list[str]


class EvaluateSchema(BaseModel):
    score: int = Field(ge=0, le=10)
    goodPoints: list[str]
    missingPoints: list[str]
    improvedAnswer: str
    followUpQuestion: str


class FinalReportSchema(BaseModel):
    overallReadinessScore: int = Field(ge=0, le=100)
    strengths: list[str]
    weaknesses: list[str]
    recommendedPreparation: list[str]
    finalAdvice: str


def _format_context(docs: list) -> str:
    return "\n\n".join(
        [
            f"[chunk {doc.metadata.get('chunkIndex', 'n/a')}] {doc.page_content}"
            for doc in docs
        ]
    )


def _trim_list(values: list[str], max_items: int) -> list[str]:
    return [value.strip() for value in values if value and value.strip()][:max_items]


def _clip_strings(values: list[str], max_items: int, max_chars: int) -> list[str]:
    return [value.strip()[:max_chars] for value in values if value and value.strip()][
        :max_items
    ]


def _is_repeated_question(question: str, previous_questions: list[str]) -> bool:
    normalized = question.strip().casefold()
    if not normalized:
        return False
    previous_set = {
        previous_question.strip().casefold()
        for previous_question in previous_questions
        if previous_question and previous_question.strip()
    }
    return normalized in previous_set


def _tokenize(text: str) -> set[str]:
    return {
        token
        for token in re.findall(r"[a-zA-Z0-9\-\+]+", (text or "").lower())
        if len(token) > 2
    }


def _ensure_question_points_alignment(
    question_text: str,
    expected_points: list[str],
) -> list[str]:
    # Keep points concise and relevant to the actual question topic.
    question_tokens = _tokenize(question_text)
    if not question_tokens:
        return _trim_list(expected_points, max_items=4)

    filtered_points: list[str] = []
    for point in _trim_list(expected_points, max_items=6):
        point_tokens = _tokenize(point)
        overlap = question_tokens.intersection(point_tokens)
        if overlap:
            filtered_points.append(point)

    if filtered_points:
        return filtered_points[:4]
    return _trim_list(expected_points, max_items=4)


def _is_same_question_text(first: str, second: str) -> bool:
    return (first or "").strip().casefold() == (second or "").strip().casefold()


def _flatten_missing_points(evaluations: list[dict[str, Any]]) -> list[str]:
    flattened: list[str] = []
    for evaluation in evaluations:
        missing_points = evaluation.get("missingPoints") if isinstance(evaluation, dict) else None
        if not isinstance(missing_points, list):
            continue
        for point in missing_points:
            if isinstance(point, str) and point.strip():
                flattened.append(point.strip())
    return flattened


def _top_repeated_issues(items: list[str], min_count: int = 2, top_k: int = 5) -> list[str]:
    counts: dict[str, int] = {}
    original_case: dict[str, str] = {}
    for item in items:
        key = item.casefold()
        counts[key] = counts.get(key, 0) + 1
        original_case.setdefault(key, item)
    repeated = [
        original_case[key]
        for key, count in sorted(counts.items(), key=lambda pair: pair[1], reverse=True)
        if count >= min_count
    ]
    return repeated[:top_k]


def analyze_resume_vs_jd(state: AnalyzeState) -> AnalyzeState:
    job_description = (state.get("job_description") or "").strip()
    if not job_description:
        raise ValueError("Job description is required.")

    docs = retrieve_resume_chunks(
        query=job_description,
        top_k=settings.RETRIEVAL_TOP_K,
    )
    if not docs:
        raise ValueError(
            "No resume found in vector store. Please upload a resume first."
        )

    interview_mode = (state.get("interview_mode") or "Technical").strip()
    resume_context = _format_context(docs)
    prompt = build_analyze_prompt(
        job_description=job_description,
        interview_mode=interview_mode,
        resume_context=resume_context,
    )

    llm = get_chat_model()
    structured_llm = llm.with_structured_output(AnalyzeReportSchema)
    result = structured_llm.invoke(prompt)

    if isinstance(result, AnalyzeReportSchema):
        report_data = result.model_dump()
    else:
        report_data = AnalyzeReportSchema.model_validate(result).model_dump()

    return {
        **state,
        "report": report_data,
    }


def generate_interview_question(state: QuestionState) -> QuestionState:
    job_description = (state.get("job_description") or "").strip()
    if not job_description:
        raise ValueError("Job description is required.")

    interview_mode = (state.get("interview_mode") or "Technical").strip() or "Technical"
    match_report = state.get("match_report") or {}
    previous_questions = _clip_strings(
        state.get("previous_questions") or [],
        max_items=12,
        max_chars=280,
    )

    prompt = build_question_prompt(
        job_description=job_description,
        interview_mode=interview_mode,
        match_report=match_report,
        previous_questions=previous_questions,
    )

    llm = get_chat_model()
    structured_llm = llm.with_structured_output(QuestionSchema)
    result = structured_llm.invoke(prompt)
    if isinstance(result, QuestionSchema):
        question_data = result.model_dump()
    else:
        question_data = QuestionSchema.model_validate(result).model_dump()

    if _is_repeated_question(question_data.get("question", ""), previous_questions):
        retry_prompt = (
            f"{prompt}\n\n"
            "Your previous question repeated one from previousQuestions. "
            "Return a different question now."
        )
        retry_result = structured_llm.invoke(retry_prompt)
        if isinstance(retry_result, QuestionSchema):
            question_data = retry_result.model_dump()
        else:
            question_data = QuestionSchema.model_validate(retry_result).model_dump()

    question_data["expectedAnswerPoints"] = _trim_list(
        _ensure_question_points_alignment(
            question_data.get("question", ""),
            question_data.get("expectedAnswerPoints", []),
        ),
        max_items=4,
    )
    question_data["question"] = (question_data.get("question") or "").strip()
    question_data["category"] = (question_data.get("category") or "").strip()

    return {
        **state,
        "result": question_data,
    }


def evaluate_interview_answer(state: EvaluateState) -> EvaluateState:
    question = (state.get("question") or "").strip()
    if not question:
        raise ValueError("Question is required.")

    answer = (state.get("answer") or "").strip()
    if not answer:
        raise ValueError("Answer is required.")

    expected_answer_points = _trim_list(
        state.get("expected_answer_points") or [],
        max_items=4,
    )
    interview_mode = (state.get("interview_mode") or "Technical").strip() or "Technical"

    prompt = build_evaluation_prompt(
        question=question,
        expected_answer_points=expected_answer_points,
        answer=answer,
        interview_mode=interview_mode,
    )

    llm = get_chat_model()
    structured_llm = llm.with_structured_output(EvaluateSchema)
    result = structured_llm.invoke(prompt)
    if isinstance(result, EvaluateSchema):
        evaluation_data = result.model_dump()
    else:
        evaluation_data = EvaluateSchema.model_validate(result).model_dump()

    evaluation_data["goodPoints"] = _trim_list(
        evaluation_data.get("goodPoints", []),
        max_items=4,
    )
    evaluation_data["missingPoints"] = _trim_list(
        evaluation_data.get("missingPoints", []),
        max_items=4,
    )
    evaluation_data["improvedAnswer"] = (
        evaluation_data.get("improvedAnswer") or ""
    ).strip()
    evaluation_data["followUpQuestion"] = (
        evaluation_data.get("followUpQuestion") or ""
    ).strip()
    if _is_same_question_text(evaluation_data["followUpQuestion"], question):
        first_missing = (
            evaluation_data["missingPoints"][0]
            if evaluation_data["missingPoints"]
            else "one missing point"
        )
        evaluation_data["followUpQuestion"] = (
            f"Can you go deeper on {first_missing} with a concrete example?"
        )

    return {
        **state,
        "result": evaluation_data,
    }


def generate_final_report(state: ReportState) -> ReportState:
    match_report = state.get("match_report") or {}
    questions = _clip_strings(state.get("questions") or [], max_items=12, max_chars=300)
    answers = _clip_strings(state.get("answers") or [], max_items=12, max_chars=700)
    evaluations = (state.get("evaluations") or [])[:12]

    prompt = build_report_prompt(
        match_report=match_report,
        questions=questions,
        answers=answers,
        evaluations=evaluations,
    )

    llm = get_chat_model()
    structured_llm = llm.with_structured_output(FinalReportSchema)
    result = structured_llm.invoke(prompt)
    if isinstance(result, FinalReportSchema):
        report_data = result.model_dump()
    else:
        report_data = FinalReportSchema.model_validate(result).model_dump()

    report_data["strengths"] = _trim_list(report_data.get("strengths", []), max_items=5)
    report_data["weaknesses"] = _trim_list(
        report_data.get("weaknesses", []),
        max_items=5,
    )
    report_data["recommendedPreparation"] = _trim_list(
        report_data.get("recommendedPreparation", []),
        max_items=5,
    )
    report_data["finalAdvice"] = (report_data.get("finalAdvice") or "").strip()

    answer_count = len(evaluations)
    if answer_count < 3:
        report_data["overallReadinessScore"] = min(
            int(report_data.get("overallReadinessScore", 0)),
            65,
        )
        limited_data_note = "This report is based on limited mock interview data."
        final_advice = report_data["finalAdvice"]
        if limited_data_note not in final_advice:
            report_data["finalAdvice"] = (
                f"{limited_data_note} {final_advice}".strip()
            )

    repeated_issues = _top_repeated_issues(_flatten_missing_points(evaluations))
    if repeated_issues:
        report_data["weaknesses"] = _trim_list(repeated_issues, max_items=5)

    return {
        **state,
        "result": report_data,
    }


graph_builder = StateGraph(AnalyzeState)
graph_builder.add_node("analyze_resume_vs_jd", analyze_resume_vs_jd)
graph_builder.add_edge(START, "analyze_resume_vs_jd")
graph_builder.add_edge("analyze_resume_vs_jd", END)
interview_graph = graph_builder.compile()


def run_analysis_graph(job_description: str, interview_mode: str) -> AnalyzeResponse:
    result_state = interview_graph.invoke(
        {
            "job_description": job_description,
            "interview_mode": interview_mode,
        }
    )
    report = result_state.get("report")
    if not report:
        raise RuntimeError("Analysis report was not generated.")
    return AnalyzeResponse.model_validate(report)


question_graph_builder = StateGraph(QuestionState)
question_graph_builder.add_node("generate_interview_question", generate_interview_question)
question_graph_builder.add_edge(START, "generate_interview_question")
question_graph_builder.add_edge("generate_interview_question", END)
question_graph = question_graph_builder.compile()


def run_question_graph(
    job_description: str,
    interview_mode: str,
    match_report: dict[str, Any],
    previous_questions: list[str],
) -> InterviewQuestionResponse:
    result_state = question_graph.invoke(
        {
            "job_description": job_description,
            "interview_mode": interview_mode,
            "match_report": match_report,
            "previous_questions": previous_questions,
        }
    )
    result = result_state.get("result")
    if not result:
        raise RuntimeError("Interview question was not generated.")
    return InterviewQuestionResponse.model_validate(result)


evaluate_graph_builder = StateGraph(EvaluateState)
evaluate_graph_builder.add_node("evaluate_interview_answer", evaluate_interview_answer)
evaluate_graph_builder.add_edge(START, "evaluate_interview_answer")
evaluate_graph_builder.add_edge("evaluate_interview_answer", END)
evaluate_graph = evaluate_graph_builder.compile()


def run_evaluation_graph(
    question: str,
    expected_answer_points: list[str],
    answer: str,
    interview_mode: str,
) -> InterviewEvaluateResponse:
    result_state = evaluate_graph.invoke(
        {
            "question": question,
            "expected_answer_points": expected_answer_points,
            "answer": answer,
            "interview_mode": interview_mode,
        }
    )
    result = result_state.get("result")
    if not result:
        raise RuntimeError("Interview evaluation was not generated.")
    return InterviewEvaluateResponse.model_validate(result)


report_graph_builder = StateGraph(ReportState)
report_graph_builder.add_node("generate_final_report", generate_final_report)
report_graph_builder.add_edge(START, "generate_final_report")
report_graph_builder.add_edge("generate_final_report", END)
report_graph = report_graph_builder.compile()


def run_report_graph(
    match_report: dict[str, Any],
    questions: list[str],
    answers: list[str],
    evaluations: list[dict[str, Any]],
) -> InterviewReportResponse:
    result_state = report_graph.invoke(
        {
            "match_report": match_report,
            "questions": questions,
            "answers": answers,
            "evaluations": evaluations,
        }
    )
    result = result_state.get("result")
    if not result:
        raise RuntimeError("Final interview report was not generated.")
    return InterviewReportResponse.model_validate(result)
