import { NextResponse } from "next/server";
import { adminDb } from "@/lib/server/firebaseAdmin";
import { randomUUID } from "crypto";
import { scoreAttempt } from "@/lib/server/scoring";

function buildGuestReview(questions, answers = {}) {
  return questions.map((q) => {
    const rawUser = answers[q.id];
    const userAnswer = rawUser === undefined ? null : rawUser;
    const correctAnswer =
      q.correctAnswer ?? q.correctOption ?? q.correctIndex ?? q.answer ?? null;

    return {
      id: q.id,
      text: q.text ?? q.question ?? "",
      question: q.question ?? q.text ?? "",
      options: Array.isArray(q.options) ? q.options : null,
      userAnswer,
      correctAnswer,
      correctIndex: typeof correctAnswer === "number" ? correctAnswer : null,
      isCorrect:
        userAnswer !== null &&
        correctAnswer !== null &&
        userAnswer === correctAnswer,
      explanation: q.explanation ?? null,
    };
  });
}

export async function POST(request, { params }) {
  const { id: examId } = await params;
  const { guestName, guestCollege, answers = {} } = await request.json();

  if (!guestName?.trim() || !guestCollege?.trim()) {
    return NextResponse.json({ error: "Name and college are required" }, { status: 400 });
  }

  const examSnap = await adminDb.collection("exams").doc(examId).get();
  if (!examSnap.exists || !examSnap.data().isPublic) {
    return NextResponse.json({ error: "This exam is not open to guests" }, { status: 403 });
  }
  const exam = examSnap.data();
  const negativeMarking = exam.negativeMarking || 0;

  const questionsSnap = await adminDb
    .collection("exams").doc(examId)
    .collection("questions")
    .get();
  const questions = questionsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const scored = scoreAttempt(questions, answers, negativeMarking);

  const attemptId = `guest_${randomUUID()}`;
  await adminDb.collection("attempts").doc(attemptId).set({
    examId,
    isGuest: true,
    isPractice: false,
    status: "submitted",
    guestName: guestName.trim(),
    guestCollege: guestCollege.trim(),
    answers,
    ...scored,
    submittedAt: new Date(),
  });

  const canShowAnswers = exam.showAnswersImmediately !== false;

  return NextResponse.json({
    ...scored,
    detailsLocked: !canShowAnswers,
    reviewQuestions: canShowAnswers ? buildGuestReview(questions, answers) : [],
  });
}
