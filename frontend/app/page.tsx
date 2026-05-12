'use client';

import type React from 'react';

import { useToast } from '@/hooks/use-toast';
import { useRef, useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Paperclip, ArrowUp, Loader2, X } from 'lucide-react';
import { ExamplePrompts } from '@/components/example-prompts';
import { ChatMessage } from '@/components/chat-message';
import { client } from '@/lib/langgraph-client';
import { PDFDocument, RetrieveDocumentsNodeUpdates } from '@/types/graphTypes';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const INTERVIEW_MODES = [
  'Technical',
  'HR',
  'Project Deep Dive',
  'System Design',
  'Mixed',
] as const;

type InterviewMode = (typeof INTERVIEW_MODES)[number];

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

type FinalInterviewReport = {
  overallReadinessScore: number;
  strengths: string[];
  weaknesses: string[];
  recommendedPreparation: string[];
  finalAdvice: string;
};

const FASTAPI_BACKEND_URL =
  process.env.NEXT_PUBLIC_FASTAPI_BACKEND_URL?.replace(/\/$/, '') ?? '';
const LEGACY_CHAT_ENABLED = Boolean(process.env.NEXT_PUBLIC_LANGGRAPH_API_URL);

const getFastApiUrl = (path: string) => {
  if (!FASTAPI_BACKEND_URL) {
    throw new Error('NEXT_PUBLIC_FASTAPI_BACKEND_URL is not set.');
  }
  return `${FASTAPI_BACKEND_URL}${path}`;
};

export default function Home() {
  const { toast } = useToast(); // Add this hook
  const [messages, setMessages] = useState<
    Array<{
      role: 'user' | 'assistant';
      content: string;
      sources?: PDFDocument[];
    }>
  >([]);
  const [input, setInput] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [interviewMode, setInterviewMode] = useState<InterviewMode>('Mixed');
  const [analysisResult, setAnalysisResult] = useState<ResumeMatchReport | null>(
    null,
  );
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [currentQuestion, setCurrentQuestion] = useState<InterviewQuestion | null>(
    null,
  );
  const [previousQuestions, setPreviousQuestions] = useState<string[]>([]);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [isGeneratingQuestion, setIsGeneratingQuestion] = useState(false);
  const [generatedQuestions, setGeneratedQuestions] = useState<
    InterviewQuestion[]
  >([]);
  const [userAnswer, setUserAnswer] = useState('');
  const [userAnswersHistory, setUserAnswersHistory] = useState<string[]>([]);
  const [currentEvaluation, setCurrentEvaluation] =
    useState<AnswerEvaluation | null>(null);
  const [evaluations, setEvaluations] = useState<AnswerEvaluation[]>([]);
  const [isEvaluatingAnswer, setIsEvaluatingAnswer] = useState(false);
  const [finalReport, setFinalReport] = useState<FinalInterviewReport | null>(
    null,
  );
  const [finalReportError, setFinalReportError] = useState<string | null>(null);
  const [isGeneratingFinalReport, setIsGeneratingFinalReport] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [expandedMatchedSkills, setExpandedMatchedSkills] = useState(false);
  const [expandedMissingSkills, setExpandedMissingSkills] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null); // Track the AbortController
  const messagesEndRef = useRef<HTMLDivElement>(null); // Add this ref
  const lastRetrievedDocsRef = useRef<PDFDocument[]>([]); // useRef to store the last retrieved documents

  useEffect(() => {
    // Create a thread when the component mounts
    const initThread = async () => {
      if (!LEGACY_CHAT_ENABLED || !client) return;

      // Skip if we already have a thread
      if (threadId) return;

      try {
        const thread = await client.createThread();

        setThreadId(thread.thread_id);
      } catch (error) {
        console.error('Error creating thread:', error);
      }
    };
    initThread();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !threadId || isLoading) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const userMessage = input.trim();
    setMessages((prev) => [
      ...prev,
      { role: 'user', content: userMessage, sources: undefined }, // Clear sources for new user message
      { role: 'assistant', content: '', sources: undefined }, // Clear sources for new assistant message
    ]);
    setInput('');
    setIsLoading(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    lastRetrievedDocsRef.current = []; // Clear the last retrieved documents

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: userMessage,
          threadId,
        }),
        signal: abortController.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No reader available');

      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunkStr = decoder.decode(value);
        const lines = chunkStr.split('\n').filter(Boolean);

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;

          const sseString = line.slice('data: '.length);
          let sseEvent: any;
          try {
            sseEvent = JSON.parse(sseString);
          } catch (err) {
            console.error('Error parsing SSE line:', err, line);
            continue;
          }

          const { event, data } = sseEvent;

          if (event === 'messages/partial') {
            if (Array.isArray(data)) {
              const lastObj = data[data.length - 1];
              if (lastObj?.type === 'ai') {
                const partialContent = lastObj.content ?? '';

                // Only display if content is a string message
                if (
                  typeof partialContent === 'string' &&
                  !partialContent.startsWith('{')
                ) {
                  setMessages((prev) => {
                    const newArr = [...prev];
                    if (
                      newArr.length > 0 &&
                      newArr[newArr.length - 1].role === 'assistant'
                    ) {
                      newArr[newArr.length - 1].content = partialContent;
                      newArr[newArr.length - 1].sources =
                        lastRetrievedDocsRef.current;
                    }

                    return newArr;
                  });
                }
              }
            }
          } else if (event === 'updates' && data) {
            if (
              data &&
              typeof data === 'object' &&
              'retrieveDocuments' in data &&
              data.retrieveDocuments &&
              Array.isArray(data.retrieveDocuments.documents)
            ) {
              const retrievedDocs = (data as RetrieveDocumentsNodeUpdates)
                .retrieveDocuments.documents as PDFDocument[];

              // // Handle documents here
              lastRetrievedDocsRef.current = retrievedDocs;
              console.log('Retrieved documents:', retrievedDocs);
            } else {
              // Clear the last retrieved documents if it's a direct answer
              lastRetrievedDocsRef.current = [];
            }
          } else {
            console.log('Unknown SSE event:', event, data);
          }
        }
      }
    } catch (error) {
      console.error('Error sending message:', error);
      toast({
        title: 'Error',
        description:
          'Failed to send message. Please try again.\n' +
          (error instanceof Error ? error.message : 'Unknown error'),
        variant: 'destructive',
      });
      setMessages((prev) => {
        const newArr = [...prev];
        newArr[newArr.length - 1].content =
          'Sorry, there was an error processing your message.';
        return newArr;
      });
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    if (selectedFiles.length === 0) return;
    setUploadError(null);
    setUploadStatus(null);

    const nonPdfFiles = selectedFiles.filter(
      (file) => file.type !== 'application/pdf',
    );
    if (nonPdfFiles.length > 0) {
      toast({
        title: 'Invalid file type',
        description: 'Please upload resume PDF files only',
        variant: 'destructive',
      });
      return;
    }

    setIsUploading(true);
    try {
      const uploadedFiles: File[] = [];
      const failedUploads: string[] = [];

      for (const file of selectedFiles) {
        const formData = new FormData();
        formData.append('file', file);

        const response = await fetch(getFastApiUrl('/api/resume/upload'), {
          method: 'POST',
          body: formData,
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          const errorMessage =
            (data as { detail?: string }).detail ||
            (data as { error?: string }).error ||
            'Failed to upload file.';
          failedUploads.push(`${file.name}: ${errorMessage}`);
          continue;
        }

        uploadedFiles.push(file);
      }

      if (uploadedFiles.length > 0) {
        setFiles((prev) => [...prev, ...uploadedFiles]);
        const successMessage = `${uploadedFiles.length} resume file${uploadedFiles.length > 1 ? 's' : ''} uploaded successfully.`;
        setUploadStatus(successMessage);
        toast({
          title: 'Upload complete',
          description: successMessage,
          variant: 'default',
        });
      }

      if (failedUploads.length > 0) {
        const errorMessage = failedUploads.join(' ');
        setUploadError(errorMessage);
        toast({
          title: 'Upload failed',
          description: errorMessage,
          variant: 'destructive',
        });
      }
    } catch (error) {
      console.error('Error uploading files:', error);
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to upload resume files. Please try again.';
      setUploadError(errorMessage);
      toast({
        title: 'Upload failed',
        description: errorMessage,
        variant: 'destructive',
      });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveFile = (fileToRemove: File) => {
    setFiles(files.filter((file) => file !== fileToRemove));
    toast({
      title: 'Resume removed',
      description: `${fileToRemove.name} has been removed`,
      variant: 'default',
    });
  };

  const handleAnalyzeResumeAndJd = async () => {
    setAnalysisError(null);

    if (!files.length) {
      const errorMessage =
        'Please upload at least one resume PDF before analysis.';
      setAnalysisResult(null);
      setAnalysisError(errorMessage);
      toast({
        title: 'Resume required',
        description: errorMessage,
        variant: 'destructive',
      });
      return;
    }

    if (!jobDescription.trim()) {
      const errorMessage = 'Job description is required.';
      setAnalysisResult(null);
      setAnalysisError(errorMessage);
      toast({
        title: 'Job description required',
        description: errorMessage,
        variant: 'destructive',
      });
      return;
    }

    setIsAnalyzing(true);
    setAnalysisResult(null);
    setCurrentQuestion(null);
    setCurrentEvaluation(null);
    setQuestionError(null);
    setUserAnswer('');
    setGeneratedQuestions([]);
    setUserAnswersHistory([]);
    setPreviousQuestions([]);
    setEvaluations([]);
    setFinalReport(null);
    setFinalReportError(null);

    try {
      const response = await fetch(getFastApiUrl('/api/interview/analyze'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jobDescription: jobDescription.trim(),
          interviewMode,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          (data as { detail?: string }).detail ||
            (data as { error?: string }).error ||
            'Failed to analyze resume and JD.',
        );
      }

      setAnalysisResult(data as ResumeMatchReport);
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to analyze resume and JD.';
      setAnalysisError(errorMessage);
      toast({
        title: 'Analysis failed',
        description: errorMessage,
        variant: 'destructive',
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleGenerateQuestion = async () => {
    setQuestionError(null);

    if (!jobDescription.trim()) {
      const errorMessage = 'Job description is required.';
      setQuestionError(errorMessage);
      toast({
        title: 'Job description required',
        description: errorMessage,
        variant: 'destructive',
      });
      return;
    }

    if (!analysisResult) {
      const errorMessage = 'Run Analyze Resume + JD before generating questions.';
      setQuestionError(errorMessage);
      toast({
        title: 'Match report required',
        description: errorMessage,
        variant: 'destructive',
      });
      return;
    }

    setIsGeneratingQuestion(true);
    setCurrentEvaluation(null);
    setFinalReport(null);
    setFinalReportError(null);

    try {
      const response = await fetch(getFastApiUrl('/api/interview/question'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jobDescription: jobDescription.trim(),
          interviewMode,
          matchReport: analysisResult,
          previousQuestions,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          (data as { detail?: string }).detail ||
            (data as { error?: string }).error ||
            'Failed to generate interview question.',
        );
      }

      const nextQuestion = data as InterviewQuestion;
      setCurrentQuestion(nextQuestion);
      setPreviousQuestions((prev) => [...prev, nextQuestion.question]);
      setGeneratedQuestions((prev) => [...prev, nextQuestion]);
      setUserAnswer('');
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to generate interview question.';
      setQuestionError(errorMessage);
      toast({
        title: 'Question generation failed',
        description: errorMessage,
        variant: 'destructive',
      });
    } finally {
      setIsGeneratingQuestion(false);
    }
  };

  const handleEvaluateAnswer = async () => {
    if (!currentQuestion) {
      toast({
        title: 'Question required',
        description: 'Generate a question before evaluating an answer.',
        variant: 'destructive',
      });
      return;
    }

    if (!userAnswer.trim()) {
      toast({
        title: 'Answer required',
        description: 'Write your answer in the textarea before evaluation.',
        variant: 'destructive',
      });
      return;
    }

    setIsEvaluatingAnswer(true);
    setFinalReport(null);
    setFinalReportError(null);

    try {
      const response = await fetch(getFastApiUrl('/api/interview/evaluate'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          question: currentQuestion.question,
          expectedAnswerPoints: currentQuestion.expectedAnswerPoints,
          answer: userAnswer.trim(),
          interviewMode,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          (data as { detail?: string }).detail ||
            (data as { error?: string }).error ||
            'Failed to evaluate answer.',
        );
      }

      const evaluation = data as AnswerEvaluation;
      setCurrentEvaluation(evaluation);
      setUserAnswersHistory((prev) => [...prev, userAnswer.trim()]);
      setEvaluations((prev) => [...prev, evaluation]);
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to evaluate answer.';
      toast({
        title: 'Evaluation failed',
        description: errorMessage,
        variant: 'destructive',
      });
    } finally {
      setIsEvaluatingAnswer(false);
    }
  };

  const handleGenerateFinalReport = async () => {
    setFinalReportError(null);

    if (!analysisResult) {
      const errorMessage = 'Run Analyze Resume + JD before final report.';
      setFinalReportError(errorMessage);
      toast({
        title: 'Match report required',
        description: errorMessage,
        variant: 'destructive',
      });
      return;
    }

    if (!generatedQuestions.length) {
      const errorMessage =
        'Generate at least one interview question before final report.';
      setFinalReportError(errorMessage);
      toast({
        title: 'Question required',
        description: errorMessage,
        variant: 'destructive',
      });
      return;
    }

    if (!userAnswersHistory.length || !evaluations.length) {
      const errorMessage =
        'Answer and evaluate at least one question before final report.';
      setFinalReportError(errorMessage);
      toast({
        title: 'Evaluation required',
        description: errorMessage,
        variant: 'destructive',
      });
      return;
    }

    setIsGeneratingFinalReport(true);
    setFinalReport(null);

    try {
      const response = await fetch(getFastApiUrl('/api/interview/report'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          matchReport: analysisResult,
          questions: generatedQuestions.map(
            (generatedQuestion) => generatedQuestion.question,
          ),
          answers: userAnswersHistory,
          evaluations,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          (data as { detail?: string }).detail ||
            (data as { error?: string }).error ||
            'Failed to generate final interview report.',
        );
      }

      setFinalReport(data as FinalInterviewReport);
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to generate final interview report.';
      setFinalReportError(errorMessage);
      toast({
        title: 'Final report failed',
        description: errorMessage,
        variant: 'destructive',
      });
    } finally {
      setIsGeneratingFinalReport(false);
    }
  };

  const renderAnalysisList = (items: string[]) => {
    if (!items.length) {
      return <p className="text-sm text-muted-foreground">None</p>;
    }
    return (
      <ul className="list-disc list-inside space-y-1 text-sm">
        {items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    );
  };

  const renderSkillBadges = (
    items: string[],
    expanded: boolean,
    setExpanded: (value: boolean) => void,
    variant: 'secondary' | 'destructive' = 'secondary',
  ) => {
    if (!items.length) {
      return <p className="text-sm text-muted-foreground">None</p>;
    }

    const maxPreview = 10;
    const visibleItems = expanded ? items : items.slice(0, maxPreview);

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {visibleItems.map((item, index) => (
            <Badge
              key={`${item}-${index}`}
              variant={variant}
              className="font-medium"
            >
              {item}
            </Badge>
          ))}
        </div>
        {items.length > maxPreview && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : `Show all (${items.length})`}
          </Button>
        )}
      </div>
    );
  };

  const canAnalyze = Boolean(files.length) && Boolean(jobDescription.trim());
  const canGenerateQuestion = Boolean(analysisResult);
  const canEvaluateAnswer = Boolean(currentQuestion) && Boolean(userAnswer.trim());
  const canGenerateFinalReport = Boolean(evaluations.length);

  return (
    <main className="min-h-screen w-full bg-background p-4 md:p-6">
      <div className="mx-auto grid w-full max-w-7xl gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)] lg:self-start">
          <Card className="h-full border shadow-sm">
            <CardContent className="flex h-full flex-col gap-4 overflow-y-auto p-4">
              <div>
                <h1 className="text-2xl font-semibold">HirePrep AI</h1>
                <p className="text-sm text-muted-foreground">
                  Resume + Job Description Interview Prep Assistant
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Resume Upload</p>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".pdf"
                  multiple
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full justify-start"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                >
                  {isUploading ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Uploading...
                    </span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <Paperclip className="h-4 w-4" />
                      Upload Resume PDF
                    </span>
                  )}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {files.length} file{files.length === 1 ? '' : 's'} uploaded
                </p>
                {files.length > 0 && (
                  <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto rounded-md border p-2">
                    {files.map((file, index) => (
                      <Badge
                        key={`${file.name}-${index}`}
                        variant="outline"
                        className="flex items-center gap-1"
                      >
                        <span className="max-w-[180px] truncate">{file.name}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveFile(file)}
                          className="rounded p-0.5 hover:bg-muted"
                          aria-label={`Remove ${file.name}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
                {uploadStatus && (
                  <p className="text-xs text-green-700">{uploadStatus}</p>
                )}
                {uploadError && (
                  <p className="text-xs text-destructive">{uploadError}</p>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Job Description</p>
                <Textarea
                  value={jobDescription}
                  onChange={(e) => setJobDescription(e.target.value)}
                  placeholder="Paste the job description here..."
                  className="min-h-[160px]"
                />
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Interview Mode</p>
                <Select
                  value={interviewMode}
                  onValueChange={(value) => setInterviewMode(value as InterviewMode)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select interview mode" />
                  </SelectTrigger>
                  <SelectContent>
                    {INTERVIEW_MODES.map((mode) => (
                      <SelectItem key={mode} value={mode}>
                        {mode}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Button
                  type="button"
                  className="w-full"
                  onClick={handleAnalyzeResumeAndJd}
                  disabled={isAnalyzing || isUploading || !canAnalyze}
                >
                  {isAnalyzing ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Analyzing...
                    </span>
                  ) : (
                    'Analyze Resume + JD'
                  )}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={handleGenerateQuestion}
                  disabled={isGeneratingQuestion || !canGenerateQuestion}
                >
                  {isGeneratingQuestion ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating...
                    </span>
                  ) : (
                    'Generate Question'
                  )}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={handleGenerateFinalReport}
                  disabled={isGeneratingFinalReport || !canGenerateFinalReport}
                >
                  {isGeneratingFinalReport ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Building...
                    </span>
                  ) : (
                    'Generate Final Report'
                  )}
                </Button>
              </div>

              {(analysisError || questionError || finalReportError) && (
                <div className="space-y-2">
                  {analysisError && (
                    <p className="text-xs text-destructive">{analysisError}</p>
                  )}
                  {questionError && (
                    <p className="text-xs text-destructive">{questionError}</p>
                  )}
                  {finalReportError && (
                    <p className="text-xs text-destructive">{finalReportError}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </aside>

        <section className="space-y-4">
          <Card className="border shadow-sm">
            <CardContent className="p-4">
              <h2 className="text-lg font-semibold">Resume + JD Match Report</h2>
              {!analysisResult ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Upload a resume, add a job description, then click Analyze.
                </p>
              ) : (
                <div className="mt-3 space-y-4">
                  <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2">
                    <span className="text-sm font-medium">Match Score</span>
                    <span className="text-sm font-semibold">
                      {analysisResult.matchScore}%
                    </span>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Matched Skills</p>
                      {renderSkillBadges(
                        analysisResult.matchedSkills,
                        expandedMatchedSkills,
                        setExpandedMatchedSkills,
                        'secondary',
                      )}
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Missing Skills</p>
                      {renderSkillBadges(
                        analysisResult.missingSkills,
                        expandedMissingSkills,
                        setExpandedMissingSkills,
                        'destructive',
                      )}
                    </div>
                    <div>
                      <p className="mb-1 text-sm font-medium">Strong Projects</p>
                      {renderAnalysisList(analysisResult.strongProjects.slice(0, 8))}
                    </div>
                    <div>
                      <p className="mb-1 text-sm font-medium">Weak Areas</p>
                      {renderAnalysisList(analysisResult.weakAreas.slice(0, 8))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1 text-sm font-medium">
                      Suggested Interview Topics
                    </p>
                    {renderAnalysisList(
                      analysisResult.suggestedInterviewTopics.slice(0, 8),
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-primary/40 shadow-md">
            <CardContent className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Current Mock Question</h2>
                <div className="flex items-center gap-2">
                  {currentQuestion && (
                    <Badge variant="outline">
                      {currentQuestion.category} · {currentQuestion.difficulty}
                    </Badge>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleGenerateQuestion}
                    disabled={isGeneratingQuestion || !canGenerateQuestion}
                  >
                    {isGeneratingQuestion ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Generating...
                      </span>
                    ) : (
                      'Generate New Question'
                    )}
                  </Button>
                </div>
              </div>
              {!currentQuestion ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  Generate a question after analyzing your resume and job
                  description.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  <p className="text-sm">{currentQuestion.question}</p>
                  <div>
                    <p className="mb-1 text-sm font-medium">Expected Answer Points</p>
                    {renderAnalysisList(currentQuestion.expectedAnswerPoints)}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border shadow-sm">
            <CardContent className="p-4 space-y-3">
              <h2 className="text-lg font-semibold">Your Answer</h2>
              <Textarea
                value={userAnswer}
                onChange={(e) => setUserAnswer(e.target.value)}
                placeholder={
                  currentQuestion
                    ? 'Write your answer to the current question...'
                    : 'Generate a question first, then write your answer here...'
                }
                className="min-h-[150px]"
                disabled={!currentQuestion || isEvaluatingAnswer}
              />
              <Button
                type="button"
                onClick={handleEvaluateAnswer}
                disabled={isEvaluatingAnswer || !canEvaluateAnswer}
              >
                {isEvaluatingAnswer ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Evaluating...
                  </span>
                ) : (
                  'Evaluate Answer'
                )}
              </Button>
            </CardContent>
          </Card>

          {currentEvaluation && (
            <Card className="border shadow-sm">
              <CardContent className="p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold">Answer Evaluation</h2>
                  <Badge variant="secondary">Score: {currentEvaluation.score}/10</Badge>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <p className="mb-1 text-sm font-medium">Good Points</p>
                    {renderAnalysisList(currentEvaluation.goodPoints)}
                  </div>
                  <div>
                    <p className="mb-1 text-sm font-medium">Missing Points</p>
                    {renderAnalysisList(currentEvaluation.missingPoints)}
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-sm font-medium">Improved Answer</p>
                  <p className="text-sm whitespace-pre-wrap">
                    {currentEvaluation.improvedAnswer}
                  </p>
                </div>
                <div>
                  <p className="mb-1 text-sm font-medium">Follow-Up Question</p>
                  <p className="text-sm">{currentEvaluation.followUpQuestion}</p>
                </div>
              </CardContent>
            </Card>
          )}

          {finalReport && (
            <Card className="border shadow-sm">
              <CardContent className="p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold">Final Interview Report</h2>
                  <Badge variant="secondary">
                    Readiness: {finalReport.overallReadinessScore}/100
                  </Badge>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <p className="mb-1 text-sm font-medium">Strengths</p>
                    {renderAnalysisList(finalReport.strengths)}
                  </div>
                  <div>
                    <p className="mb-1 text-sm font-medium">Weaknesses</p>
                    {renderAnalysisList(finalReport.weaknesses)}
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-sm font-medium">Recommended Preparation</p>
                  {renderAnalysisList(finalReport.recommendedPreparation)}
                </div>
                <div>
                  <p className="mb-1 text-sm font-medium">Final Advice</p>
                  <p className="text-sm whitespace-pre-wrap">{finalReport.finalAdvice}</p>
                </div>
              </CardContent>
            </Card>
          )}

          {evaluations.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Interview session entries: {generatedQuestions.length} question(s),{' '}
              {userAnswersHistory.length} answer(s), {evaluations.length}{' '}
              evaluation(s).
            </p>
          )}

          {LEGACY_CHAT_ENABLED && (
            <Card className="border shadow-sm">
              <CardContent className="space-y-4 p-4">
                <div>
                  <h2 className="text-lg font-semibold">Legacy Chat (Optional)</h2>
                  <p className="text-xs text-muted-foreground">
                    This section uses the older LangGraph chat flow.
                  </p>
                </div>
                {messages.length === 0 ? (
                  <ExamplePrompts onPromptSelect={setInput} />
                ) : (
                  <div className="max-h-[320px] space-y-3 overflow-y-auto pr-1">
                    {messages.map((message, i) => (
                      <ChatMessage key={i} message={message} />
                    ))}
                    <div ref={messagesEndRef} />
                  </div>
                )}
                <form onSubmit={handleSubmit}>
                  <div className="flex gap-2 rounded-md border bg-gray-50">
                    <Input
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder="Ask HirePrep AI..."
                      className="h-11 border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0"
                      disabled={isLoading || !threadId}
                    />
                    <Button
                      type="submit"
                      size="icon"
                      className="h-11 rounded-none"
                      disabled={!input.trim() || isLoading || !threadId}
                    >
                      {isLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ArrowUp className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </section>
      </div>
    </main>
  );
}
