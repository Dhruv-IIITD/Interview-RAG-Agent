import { createServerClient } from '@/lib/langgraph-server';
import { NextResponse } from 'next/server';

type AnalyzeRequestBody = {
  jobDescription?: string;
  interviewMode?: string;
};

export async function POST(req: Request) {
  try {
    const { jobDescription, interviewMode } =
      (await req.json()) as AnalyzeRequestBody;

    if (!jobDescription || !jobDescription.trim()) {
      return NextResponse.json(
        { error: 'Job description is required.' },
        { status: 400 },
      );
    }

    const assistantId =
      process.env.LANGGRAPH_ANALYSIS_ASSISTANT_ID || 'analysis_graph';
    const serverClient = createServerClient();
    const thread = await serverClient.createThread({
      feature: 'resume-jd-analysis',
    });

    await serverClient.client.runs.wait(thread.thread_id, assistantId, {
      input: {
        jobDescription: jobDescription.trim(),
        interviewMode: interviewMode || 'Mixed',
      },
      config: {
        configurable: {
          retrieverProvider: 'memory',
          k: 4,
        },
      },
    });

    const state = await serverClient.getThreadState<{
      report?: Record<string, unknown>;
    }>(thread.thread_id);

    const report = state.values?.report;
    if (!report) {
      throw new Error('Analysis report was not generated.');
    }

    return NextResponse.json(report);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to analyze resume and JD';
    const status =
      message.includes('required') || message.includes('No resume chunks found')
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
