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

  // FIX: পরীক্ষার উইন্ডো খোলা থাকলে সাবমিটের পর সাথে সাথে মেরিট লিস্ট আটকে রাখা হলো;
  // উইন্ডো শেষ হলে (বা non-windowed এক্সাম হলে) মেরিট আসবে।
  const isWindowed = !!(exam.startAt && exam.endAt);
  const endMs =
    typeof exam.endAt?.toMillis === "function"
      ? exam.endAt.toMillis()
      : typeof exam.endAt === "number"
        ? exam.endAt
        : null;
  const windowClosed = !isWindowed || (endMs !== null && Date.now() >= endMs);
  const canShowMerit = countsTowardMerit && windowClosed;

  let merit = [];
  let stats = {};
  if (canShowMerit) {
    try {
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
    meritLocked: countsTowardMerit && !windowClosed,
    stats,
    detailsLocked: false,
  });
}


