import { adminApi } from "../api/admin.api.js";

/**
 * Layer 2 (Domain): Admin review actions and LLM cost/latency auditing.
 */
export const adminService = {
  getReviewQueue(filters = {}) {
    return adminApi.getReviewQueue(filters);
  },

  approveQuestion(questionId, note = "") {
    return adminApi.reviewQuestion(questionId, { action: "APPROVE", note });
  },

  rejectQuestion(questionId, note = "") {
    return adminApi.reviewQuestion(questionId, { action: "REJECT", note });
  },

  editAndApproveQuestion(questionId, { questionBn, shortAnswerBn, finalAnswer, note = "" }) {
    const editedQuestion = {};
    if (questionBn?.trim()) editedQuestion.questionBn = questionBn.trim();
    if (shortAnswerBn?.trim()) editedQuestion.shortAnswerBn = shortAnswerBn.trim();
    if (finalAnswer !== undefined) {
      editedQuestion.finalAnswer = finalAnswer?.trim() || null;
    }

    if (Object.keys(editedQuestion).length === 0) {
      throw new Error("সম্পাদনার জন্য অন্তত একটি ফিল্ড পরিবর্তন করুন।");
    }

    return adminApi.reviewQuestion(questionId, {
      action: "EDIT",
      note,
      editedQuestion,
    });
  },

  getDocumentRuns(documentId) {
    const clean = (documentId ?? "").trim();
    if (!/^[a-f\d]{24}$/i.test(clean)) {
      throw new Error("অনুগ্রহ করে একটি বৈধ ২৪-অক্ষরের ডকুমেন্ট আইডি দিন।");
    }
    return adminApi.getDocumentRuns(clean);
  },
};
