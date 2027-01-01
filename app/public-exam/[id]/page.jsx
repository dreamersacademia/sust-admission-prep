"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { Lock, LockKeyhole, CheckCircle2, XCircle, MinusCircle } from "lucide-react";
import MathRenderer from "@/components/MathRenderer";
import Mascot from "@/components/Mascot";
import { fetchExamById, fetchQuestionsForExam, submitGuestExam } from "@/lib/dataLayer";
import { formatCountdown, cn, moodForScore } from "@/lib/utils";

const ANSWER_LOCK_DELAY_MS = 1500;

function normalizeOptionEntries(options) {
  if (!options) return [];
  if (Array.isArray(options)) {
    return options.map((opt, idx) => ({ key: idx, label: String.fromCharCode(65 + idx), text: opt }));
  }
  if (typeof options === "object") {
    return Object.entries(options).map(([key, text]) => ({ key, label: key, text }));
  }
  return [];
}

function isSameAnswer(a, b) {
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return String(a).trim().toUpperCase() === String(b).trim().toUpperCase();
}

export default function PublicExamPage() {
  const { id } = useParams();
  const [exam, setExam] = useState(null);
  const [questions, setQuestions] = useState(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchExamById(id)
      .then((examData) => {
        if (cancelled) return;
        setExam(examData);
        if (!examData?.isPublic) return [];
        return fetchQuestionsForExam(id);
      })
      .then((qs) => !cancelled && qs && setQuestions(qs))
      .catch((err) => !cancelled && setLoadError(err.message));
    return () => { cancelled = true; };
  }, [id]);

  const [guestName, setGuestName] = useState("");
  const [guestCollege, setGuestCollege] = useState("");
  const [started, setStarted] = useState(false);
  const [answers, setAnswers] = useState({});
  const [locked, setLocked] = useState({});
  const [pending, setPending] = useState(null);
  const lockTimers = useRef({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [scoreResult, setScoreResult] = useState(null);

  const examEndAt = useMemo(
    () => Date.now() + (exam?.durationMinutes || 60) * 60 * 1000,
    [exam]
  );
  const [remainingMs, setRemainingMs] = useState(examEndAt - Date.now());

  useEffect(() => {
    if (!started) return;
    const tick = setInterval(() => setRemainingMs(Math.max(0, examEndAt - Date.now())), 1000);
    return () => clearInterval(tick);
  }, [started, examEndAt]);

  const chooseOption = useCallback((questionId, optionIndex) => {
    if (locked[questionId]) return;
    if (lockTimers.current[questionId]) clearTimeout(lockTimers.current[questionId]);
    setPending({ questionId, optionIndex });
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }));
    lockTimers.current[questionId] = setTimeout(() => {
      setLocked((prev) => ({ ...prev, [questionId]: true }));
      setPending(null);
    }, ANSWER_LOCK_DELAY_MS);
  }, [locked]);

  useEffect(() => () => Object.values(lockTimers.current).forEach(clearTimeout), []);

  function handleSubmit() {
    setSubmitting(true);
    submitGuestExam(id, { guestName, guestCollege, answers })
      .then((res) => {
        setScoreResult(res);
        setSubmitted(true);
      })
      .catch((err) => setLoadError(err.message))
      .finally(() => setSubmitting(false));
  }

  if (loadError) return <p className="p-6 text-center text-sm text-danger">{loadError}</p>;
  if (!exam) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50 dark:bg-ink-950">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 dark:border-ink-700 border-t-marigold-500" />
      </div>
    );
  }
  if (!exam.isPublic) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-2 bg-ink-50 dark:bg-ink-950 px-6 text-center">
        <Lock className="text-ink-400" size={28} />
        <p className="text-sm text-ink-400" lang="bn">এই পরীক্ষাটি পাবলিক লিংকের জন্য উন্মুক্ত নয়।</p>
      </main>
    );
  }

  if (submitted && scoreResult) {
    const displayScore = scoreResult.netScore ?? scoreResult.correctCount;
    const scorePct = scoreResult.total ? Math.round((displayScore / scoreResult.total) * 100) : 0;
    const formattedScore = Number.isInteger(displayScore) ? displayScore : displayScore.toFixed(2);
    const reviewItems = Array.isArray(scoreResult.reviewQuestions) ? scoreResult.reviewQuestions : [];

    return (
      <main className="min-h-screen bg-ink-50 dark:bg-ink-950 px-4 py-8">
        <div className="mx-auto max-w-2xl space-y-6">
          <div className="flex flex-col items-center gap-3 rounded-xl2 border border-ink-100 dark:border-ink-800 bg-white dark:bg-ink-900 p-6 text-center shadow-card">
            <Mascot mood={moodForScore(scorePct)} size="lg" />
            <h1 className="font-display text-base font-semibold" lang="bn">জমা হয়েছে, ধন্যবাদ {guestName}!</h1>
            <p className="font-display text-3xl font-bold text-ink-900 dark:text-white">
              {formattedScore}<span className="text-lg text-ink-400">/{scoreResult.total}</span>
            </p>
            {scoreResult.wrongCount !== undefined && (
              <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-ink-500 dark:text-ink-400" lang="bn">
                <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 size={14} /> সঠিক {scoreResult.correctCount}
                </span>
                <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400">
                  <XCircle size={14} /> ভুল {scoreResult.wrongCount}
                </span>
                <span className="flex items-center gap-1 text-ink-400">
                  <MinusCircle size={14} /> স্কিপ {scoreResult.skippedCount}
                </span>
              </div>
            )}
          </div>

          {scoreResult.detailsLocked ? (
            <p className="rounded-xl2 border border-ink-100 dark:border-ink-800 bg-white dark:bg-ink-900 p-4 text-center text-xs text-ink-400" lang="bn">
              এই পরীক্ষার উত্তর রিভিউ বর্তমানে বন্ধ রাখা হয়েছে।
            </p>
          ) : reviewItems.length > 0 ? (
            <section className="space-y-4">
              <h2 className="font-display text-sm font-semibold text-ink-900 dark:text-white" lang="bn">
                প্রশ্ন ও সঠিক উত্তর রিভিউ
              </h2>
              {reviewItems.map((item, idx) => {
                const userAns = item.userAnswer ?? answers[item.id] ?? null;
                const correctAns = item.correctAnswer ?? item.correctIndex ?? null;
                const isSkipped = userAns === null || userAns === undefined;
                const isCorrect = typeof item.isCorrect === "boolean" ? item.isCorrect : isSameAnswer(userAns, correctAns);
                const optEntries = normalizeOptionEntries(item.options);

                return (
                  <div
                    key={item.id ?? idx}
                    className="rounded-xl2 border border-ink-100 dark:border-ink-800 bg-white dark:bg-ink-900 p-4 shadow-card"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-marigold-600 dark:text-marigold-400">
                        প্রশ্ন {idx + 1}
                      </p>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[10px] font-semibold",
                          isSkipped
                            ? "bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-300"
                            : isCorrect
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                        )}
                        lang="bn"
                      >
                        {isSkipped ? "স্কিপ" : isCorrect ? "সঠিক" : "ভুল"}
                      </span>
                    </div>

                    <MathRenderer text={item.question ?? item.text ?? ""} className="text-sm" />

                    {optEntries.length > 0 && (
                      <div className="mt-3 space-y-2">
                        {optEntries.map((opt) => {
                          const isUser = isSameAnswer(userAns, opt.key) || isSameAnswer(userAns, opt.label);
                          const isRight = isSameAnswer(correctAns, opt.key) || isSameAnswer(correctAns, opt.label);

                          return (
                            <div
                              key={String(opt.key)}
                              className={cn(
                                "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm",
                                isRight && "border-emerald-500 bg-emerald-500/10 font-medium text-emerald-900 dark:text-emerald-200",
                                isUser && !isRight && "border-rose-500 bg-rose-500/10 text-rose-900 dark:text-rose-200",
                                !isRight && !isUser && "border-ink-100 dark:border-ink-800 opacity-75"
                              )}
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold">{opt.label}.</span>
                                <MathRenderer text={opt.text} className="text-sm" />
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5 text-[10px] font-semibold" lang="bn">
                                {isUser && <span className="rounded bg-ink-900/10 px-1.5 py-0.5 dark:bg-white/10">তোমার উত্তর</span>}
                                {isRight && <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-700 dark:text-emerald-300">সঠিক</span>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {item.explanation && (
                      <div className="mt-3 rounded-lg bg-ink-50 dark:bg-ink-950/60 px-3 py-2 text-xs text-ink-600 dark:text-ink-300" lang="bn">
                        <span className="font-semibold">ব্যাখ্যা: </span>
                        <MathRenderer text={item.explanation} className="inline text-xs" />
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          ) : (
            <p className="rounded-xl2 border border-ink-100 dark:border-ink-800 bg-white dark:bg-ink-900 p-4 text-center text-xs text-ink-400" lang="bn">
              রিভিউ প্রশ্ন লোড হয়নি—ব্যাকএন্ড `guest-submit` থেকে `reviewQuestions` আসছে কি না চেক করুন।
            </p>
          )}
        </div>
      </main>
    );
  }

  if (!started) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-ink-50 dark:bg-ink-950 px-6 text-center">
        <Mascot mood="idle" size="lg" />
        <h1 className="font-display text-lg font-semibold" lang="bn">{exam.title}</h1>
        <p className="text-xs text-ink-400" lang="bn">গেস্ট হিসেবে অংশ নিচ্ছো — শুরু করতে তোমার নাম ও কলেজ দাও।</p>
        <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="তোমার নাম"
          className="w-full max-w-xs rounded-lg border border-ink-100 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2.5 text-sm outline-none" />
        <input value={guestCollege} onChange={(e) => setGuestCollege(e.target.value)} placeholder="তোমার কলেজের নাম"
          className="w-full max-w-xs rounded-lg border border-ink-100 dark:border-ink-700 bg-white dark:bg-ink-900 px-3 py-2.5 text-sm outline-none" />
        <button disabled={!guestName.trim() || !guestCollege.trim() || !questions} onClick={() => setStarted(true)}
          className="w-full max-w-xs rounded-lg bg-ink-900 dark:bg-marigold-500 py-2.5 text-sm font-semibold text-white dark:text-ink-950 disabled:opacity-50">
          {questions ? "Start Exam" : "Loading..."}
        </button>
      </main>
    );
  }

  const answeredCount = Object.keys(answers).length;

  return (
    <main className="min-h-screen bg-ink-50 dark:bg-ink-950 pb-24">
      <header className="sticky top-0 z-20 border-b border-ink-100 dark:border-ink-800 bg-white/95 dark:bg-ink-900/95 backdrop-blur px-4 py-3 text-center">
        <p className="text-[11px] text-ink-400" lang="bn">গেস্ট মোড · {guestName}</p>
        <div className="font-display text-lg font-bold tabular-nums text-ink-900 dark:text-white">{formatCountdown(remainingMs)}</div>
        <p className="text-[11px] text-ink-400">{answeredCount}/{questions.length} উত্তর দেওয়া হয়েছে</p>
      </header>

      <div className="space-y-4 px-4 py-4">
        {questions.map((q, idx) => {
          const isLockedQ = !!locked[q.id];
          const isPendingQ = pending?.questionId === q.id;
          return (
            <div key={q.id} className="rounded-xl2 border border-ink-100 dark:border-ink-800 bg-white dark:bg-ink-900 p-4 shadow-card">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-marigold-600 dark:text-marigold-400">প্রশ্ন {idx + 1}</p>
                {isLockedQ && <span className="flex items-center gap-1 text-[10px] font-medium text-ink-400"><LockKeyhole size={10} /> Locked</span>}
                {isPendingQ && <span className="text-[10px] font-medium text-marigold-600 dark:text-marigold-400">লক হচ্ছে...</span>}
              </div>
              <MathRenderer text={q.text} className="text-sm" />
              <div className="mt-3 space-y-2">
                {q.options.map((opt, oi) => {
                  const isSelected = answers[q.id] === oi;
                  return (
                    <button
                      key={oi}
                      onClick={() => chooseOption(q.id, oi)}
                      disabled={isLockedQ && !isSelected}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition",
                        isSelected && isLockedQ && "border-marigold-500 bg-marigold-500/10 font-semibold opacity-90",
                        isSelected && !isLockedQ && "border-marigold-400 bg-marigold-500/5 font-semibold ring-2 ring-marigold-400/40",
                        !isSelected && "border-ink-100 dark:border-ink-700",
                        isLockedQ && !isSelected && "opacity-40 cursor-not-allowed"
                      )}
                    >
                      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px]", isSelected ? "border-marigold-500 bg-marigold-500 text-white" : "border-ink-300 text-ink-400")}>
                        {isSelected && isLockedQ ? <LockKeyhole size={10} /> : String.fromCharCode(65 + oi)}
                      </span>
                      <MathRenderer text={opt} className="text-sm" />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="fixed bottom-0 left-0 right-0 border-t border-ink-100 dark:border-ink-800 bg-white dark:bg-ink-900 px-4 py-3">
        <button onClick={handleSubmit} disabled={submitting} className="w-full rounded-lg bg-ink-900 dark:bg-marigold-500 py-3 text-sm font-semibold text-white dark:text-ink-950 disabled:opacity-60">
          {submitting ? "Submitting..." : "Submit"}
        </button>
      </div>
    </main>
  );
}
