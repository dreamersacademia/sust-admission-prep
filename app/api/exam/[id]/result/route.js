import { NextResponse } from "next/server";
import { adminDb, verifyRequest } from "@/lib/server/firebaseAdmin";
import { finalizeIfOverdue } from "@/lib/server/examFinalize";
import { getOrPublishAnalytics } from "@/lib/server/examAnalytics";

export async function GET(request, { params }) {
  const decoded = await verifyRequest(request);
  if (!decoded) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const examId = params.id;
  const isPracticeMode = new URL(request.url).searchParams.get("mode") === "practice";

  const examSnap = await adminDb.collection("exams").doc(examId).get();
  if (!examSnap.exists) return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  const exam = examSnap.data();

  await finalizeIfOverdue(examId, decoded.uid);

  const officialAttemptRef = adminDb.collection("attempts").doc(`${decoded.uid}_${examId}`);
  const officialSnap = await officialAttemptRef.get();
  const hasOfficialAttempt = officialSnap.exists && officialSnap.data().status === "submitted";

  const attemptRef = isPracticeMode
    ? adminDb.collection("attempts").doc(`${decoded.uid}_${examId}_practice`)
    : officialAttemptRef;
  const attemptSnap = isPracticeMode ? await attemptRef.get() : officialSnap;
  if (!attemptSnap.exists) {
    return NextResponse.json({ error: "No attempt found for this exam" }, { status: 404 });
  }
  const attempt = attemptSnap.data();

  const countsTowardMerit = !isPracticeMode && exam.type !== "practice";
  const practiceAfterOfficial = isPracticeMode && hasOfficialAttempt;

  // FIX: আগে (isWindowed && countsTowardMerit && !windowClosed) দিয়ে সাবমিটের পরও
  // প্রশ্ন/উত্তর আটকে রাখা হতো। এখন শুধু:
  // 1) retake practice হলে score-only, অথবা
  // 2) exam-এ explicitly showAnswersImmediately === false দেওয়া থাকলে score-only।
  const lockDetails =
    practiceAfterOfficial ||
    exam.showAnswersImmediately === false ||
    (!isPracticeMode && attempt.status !== "submitted");

  if (lockDetails) {
    return NextResponse.json({
      correctCount: attempt.correctCount,
      wrongCount: attempt.wrongCount ?? null,
      skippedCount: attempt.skippedCount ?? null,
      netScore: attempt.netScore ?? attempt.correctCount,
      total: attempt.total,
      negativeMarking: exam.negativeMarking || 0,
      detailsLocked: true,
    });
  }

  const questionsSnap = await adminDb
    .collection("exams").doc(examId)
    .collection("questions")
    .get();
  const questions = questionsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  let merit = [];
  let stats = {};
  if (countsTowardMerit) {
    try {
      // FIX: এক্সাম চলাকালীন merit/stats publish না হয়ে থাকলে যেন পুরো result 500 না খায়
      const analytics = await getOrPublishAnalytics(examId, questions);
      merit = analytics.merit ?? [];
      stats = analytics.stats ?? {};
    } catch {
      merit = [];
      stats = {};
    }
  }

  return NextResponse.json({
    correctCount: attempt.correctCount,
    wrongCount: attempt.wrongCount ?? null,
    skippedCount: attempt.skippedCount ?? null,
    netScore: attempt.netScore ?? attempt.correctCount,
    total: attempt.total,
    negativeMarking: exam.negativeMarking || 0,
    answers: attempt.answers,
    questions,
    merit,
    stats,
    detailsLocked: false,
  });
}

