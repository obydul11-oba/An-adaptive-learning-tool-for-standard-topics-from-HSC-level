import { progressRepository } from "../repositories/progress.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";

function encouragingStatusBn(attempts: number, accuracy: number): string {
  if (attempts === 0) return "অনুশীলন শুরু করো";
  if (accuracy >= 0.8) return "দারুণ অগ্রগতি";
  if (accuracy >= 0.5) return "ভালো এগিয়ে যাচ্ছ";
  return "অনুশীলন চালিয়ে যাও";
}

export class ProgressService {
  async getMyProgress(userId: string) {
    const [masteries, recent] = await Promise.all([
      progressRepository.findMasteryByUser(userId),
      progressRepository.findRecentAttempts(userId, 20),
    ]);

    const topicIds = masteries.map((m) => m.topicId);
    const topics = await topicRepository.findByIds(topicIds);
    const topicTitleMap = new Map(topics.map((t) => [String(t._id), t.titleBn]));

    let totalAttempted = 0;
    let totalCorrect = 0;

    const topicSummaries = masteries.map((m) => {
      totalAttempted += m.attemptsCount;
      totalCorrect += m.correctCount;
      const accuracy = m.attemptsCount > 0 ? Number((m.correctCount / m.attemptsCount).toFixed(2)) : 0;

      return {
        topicId: String(m.topicId),
        titleBn: topicTitleMap.get(String(m.topicId)) ?? "টপিক",
        attempted: m.attemptsCount,
        correct: m.correctCount,
        accuracy,
        statusBn: encouragingStatusBn(m.attemptsCount, accuracy),
        lastAttemptAt: m.lastAttemptAt.toISOString(),
      };
    });

    const overallAccuracy =
      totalAttempted > 0 ? Number((totalCorrect / totalAttempted).toFixed(2)) : 0;

    // Suggest the lowest-mastery topic that the student has practiced or started
    const nextSuggested =
      [...topicSummaries].sort((a, b) => a.accuracy - b.accuracy)[0] ?? null;

    return {
      totals: {
        attempted: totalAttempted,
        correct: totalCorrect,
        accuracy: overallAccuracy,
      },
      topics: topicSummaries,
      recentActivity: recent.map((a) => ({
        attemptId: String(a._id),
        questionId: String(a.questionId),
        topicId: String(a.topicId),
        isCorrect: a.isCorrect,
        selfAssessment: a.selfAssessment,
        attemptedAt: a.attemptedAt.toISOString(),
      })),
      nextSuggestedTopic: nextSuggested
        ? { topicId: nextSuggested.topicId, titleBn: nextSuggested.titleBn }
        : null,
    };
  }
}

export const progressService = new ProgressService();
