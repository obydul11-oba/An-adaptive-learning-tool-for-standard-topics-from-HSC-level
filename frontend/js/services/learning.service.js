import { chapterApi } from "../api/chapter.api.js";
import { questionApi } from "../api/question.api.js";
import { topicApi } from "../api/topic.api.js";

/**
 * Layer 2 (Domain): Chapter analysis, topic study, verified practice, attempts, and reporting.
 */
export const learningService = {
  getChapterAnalysis(chapterId) {
    if (!chapterId) throw new Error("অধ্যায়ের আইডি পাওয়া যায়নি।");
    return chapterApi.getAnalysis(chapterId);
  },

  getChapterTopics(chapterId) {
    if (!chapterId) throw new Error("অধ্যায়ের আইডি পাওয়া যায়নি।");
    return chapterApi.getTopics(chapterId);
  },

  getTopicDetail(topicId) {
    if (!topicId) throw new Error("টপিকের আইডি পাওয়া যায়নি।");
    return topicApi.getDetail(topicId);
  },

  getTopicQuestions(topicId, filters = {}) {
    if (!topicId) throw new Error("টপিকের আইডি পাওয়া যায়নি।");
    return topicApi.getQuestions(topicId, filters);
  },

  getQuestionSolution(questionId) {
    return questionApi.getSolution(questionId);
  },

  submitAttempt(questionId, { selectedOption = null, answerText = null, selfAssessment = null, viewedSolution = false, timeSpentS = 0 } = {}) {
    return questionApi.recordAttempt(questionId, {
      selectedOption,
      answerText: answerText?.trim() || null,
      selfAssessment: selfAssessment || null,
      viewedSolution: Boolean(viewedSolution),
      timeSpentS: Math.max(0, Math.round(timeSpentS)),
    });
  },

  reportQuestion(questionId, reason) {
    const clean = (reason ?? "").trim();
    if (clean.length < 3) {
      throw new Error("অনুগ্রহ করে কমপক্ষে ৩ অক্ষরের সমস্যার বিবরণ লিখুন।");
    }
    return questionApi.report(questionId, clean);
  },
};
