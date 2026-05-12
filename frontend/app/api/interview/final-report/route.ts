import { createServerClient } from '@/lib/langgraph-server';
import { NextResponse } from 'next/server';

type ResumeMatchReport = {
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  strongProjects: string[];
  weakAreas: string[];
  suggestedInterviewTopics: string[];
};

type InterviewQuestion = {
  question: string;
  category: string;
  difficulty: 'easy' | 'medium' | 'hard';
  expectedAnswerPoints: string[];
};

type AnswerEvaluation = {
  score: number;
  goodPoints: string[];
  missingPoints: string[];
  improvedAnswer: string;
  followUpQuestion: string;
};

type FinalReportRequestBody = {
  matchReport?: ResumeMatchReport;
  generatedQuestions?: InterviewQuestion[];
  userAnswers?: string[];
  evaluations?: AnswerEvaluation[];
};

export async function POST(req: Request) {
  try {
    const { matchReport, generatedQuestions, userAnswers, evaluations } =
      (await req.json()) as FinalReportRequestBody;

    if (!matchReport) {
      return NextResponse.json(
        { error: 'Match report is required. Analyze Resume + JD first.' },
        { status: 400 },
      );
    }

    if (!generatedQuestions?.length) {
      return NextResponse.json(
        { error: 'At least one generated question is required.' },
        { status: 400 },
      );
    }

    if (!userAnswers?.length) {
      return NextResponse.json(
        { error: 'At least one user answer is required.' },
        { status: 400 },
      );
    }

    if (!evaluations?.length) {
      return NextResponse.json(
        { error: 'At least one answer evaluation is required.' },
        { status: 400 },
      );
    }

    const assistantId =
      process.env.LANGGRAPH_FINAL_REPORT_ASSISTANT_ID || 'final_report_graph';
    const serverClient = createServerClient();
    const thread = await serverClient.createThread({
      feature: 'mock-interview-final-report',
    });

    // Keep payload concise to reduce token usage.
    const maxItems = 8;
    const trimmedQuestions = generatedQuestions.slice(-maxItems);
    const trimmedAnswers = userAnswers.slice(-maxItems);
    const trimmedEvaluations = evaluations.slice(-maxItems);

    await serverClient.client.runs.wait(thread.thread_id, assistantId, {
      input: {
        matchReport,
        generatedQuestions: trimmedQuestions,
        userAnswers: trimmedAnswers,
        evaluations: trimmedEvaluations,
      },
      config: {
        configurable: {
          retrieverProvider: 'memory',
        },
      },
    });

    const state = await serverClient.getThreadState<{
      result?: Record<string, unknown>;
    }>(thread.thread_id);

    const result = state.values?.result;
    if (!result) {
      throw new Error('Final report was not generated.');
    }

    return NextResponse.json(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Failed to generate final interview report.';
    const status = message.includes('required') ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

