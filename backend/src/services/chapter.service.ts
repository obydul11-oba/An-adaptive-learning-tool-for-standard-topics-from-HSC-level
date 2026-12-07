import { levelToPracticeTier } from "../config/tierLabels.config.js";
import { Errors } from "../core/errors.js";
import { chapterRepository } from "../repositories/chapter.repository.js";
import { documentRepository } from "../repositories/document.repository.js";
import { questionRepository } from "../repositories/question.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";

export class ChapterService {
  private async requireOwnedChapter(chapterId: string, userId: string) {
    const chapter = await chapterRepository.findById(chapterId);
    if (!chapter) {
      throw Errors.notFound("CHAPTER_NOT_FOUND", "অধ্যায়টি খুঁজে পাওয়া যায়নি।");
    }
    const doc = await documentRepository.findByIdForUser(chapter.documentId, userId);
    if (!doc) {
      throw Errors.notFound("CHAPTER_NOT_FOUND", "অধ্যায়টি খুঁজে পাওয়া যায়নি।");
    }
    return { chapter, doc };
  }

  async getChapterAnalysis(chapterId: string, userId: string) {
    const { chapter, doc } = await this.requireOwnedChapter(chapterId, userId);
    const [topics, qCountsByTopic] = await Promise.all([
      topicRepository.findByChapterId(chapterId),
      questionRepository.countVerifiedGroupedByTopicAndLevel(chapterId),
    ]);

    const sortedTopics = [...topics].sort(
      (a, b) => (a.priorityRank ?? 9999) - (b.priorityRank ?? 9999) || a.position - b.position
    );

    const foundationalConcepts: Array<Record<string, unknown>> = [];
    const standardPracticeTopics: Array<Record<string, unknown>> = [];
    const advancedPracticeTopics: Array<Record<string, unknown>> = [];
    const recommendedPath: string[] = [];
    let totalVerifiedQuestions = 0;

    for (const t of sortedTopics) {
      const tid = String(t._id);
      recommendedPath.push(tid);
      const counts = qCountsByTopic.get(tid) ?? { core: 0, standard: 0, advanced: 0 };
      totalVerifiedQuestions += counts.core + counts.standard + counts.advanced;

      const tier = levelToPracticeTier(t.complexityLevel);
      const card = {
        topicId: tid,
        key: t.key,
        titleBn: t.titleBn,
        important: t.isEssential,
        pages: `${t.printedStart}–${t.printedEnd}`,
        practiceTier: tier.practiceTier,
        tierLabelBn: tier.labelBn,
        pipelineStage: t.pipelineStage,
        questionsAvailable: counts,
      };

      if (tier.practiceTier === "CORE") foundationalConcepts.push(card);
      else if (tier.practiceTier === "STANDARD") standardPracticeTopics.push(card);
      else advancedPracticeTopics.push(card);
    }

    return {
      chapter: {
        id: String(chapter._id),
        documentId: String(doc._id),
        titleBn: chapter.titleBn,
        subject: doc.subjectCode,
        overviewBn: chapter.overviewBn,
        pageRange: `${chapter.pageStart + 1}–${chapter.pageEnd + 1}`,
      },
      learningTiers: {
        foundationalConcepts,
        standardPracticeTopics,
        advancedPracticeTopics,
      },
      recommendedPath,
      unreadablePages: doc.qualitySummary?.unreadablePages ?? [],
      totals: {
        topics: sortedTopics.length,
        questions: totalVerifiedQuestions,
      },
    };
  }

  async getChapterTopics(chapterId: string, userId: string) {
    const { chapter } = await this.requireOwnedChapter(chapterId, userId);
    const [topics, deps, qCountsByTopic] = await Promise.all([
      topicRepository.findByChapterId(chapterId),
      topicRepository.findDependenciesByChapterId(chapterId),
      questionRepository.countVerifiedGroupedByTopicAndLevel(chapterId),
    ]);

    const topicMap = new Map(topics.map((t) => [String(t._id), t]));
    const prereqMap = new Map<string, Array<{ id: string; titleBn: string }>>();
    for (const d of deps) {
      if (d.kind !== "PREREQUISITE") continue;
      const tId = String(d.topicId);
      const req = topicMap.get(String(d.requiresTopicId));
      if (!req) continue;
      const list = prereqMap.get(tId) ?? [];
      list.push({ id: String(req._id), titleBn: req.titleBn });
      prereqMap.set(tId, list);
    }

    const sorted = [...topics].sort(
      (a, b) => (a.priorityRank ?? 9999) - (b.priorityRank ?? 9999) || a.position - b.position
    );

    return {
      chapterId: String(chapter._id),
      items: sorted.map((t) => {
        const tid = String(t._id);
        const tier = levelToPracticeTier(t.complexityLevel);
        return {
          id: tid,
          key: t.key,
          parentTopicId: t.parentTopicId ? String(t.parentTopicId) : null,
          titleBn: t.titleBn,
          summaryBn: t.summaryBn,
          pages: `${t.printedStart}–${t.printedEnd}`,
          important: t.isEssential,
          priorityRank: t.priorityRank,
          practiceTier: tier.practiceTier,
          tierLabelBn: tier.labelBn,
          pipelineStage: t.pipelineStage,
          prerequisites: prereqMap.get(tid) ?? [],
          questionCounts: qCountsByTopic.get(tid) ?? { core: 0, standard: 0, advanced: 0 },
        };
      }),
    };
  }
}

export const chapterService = new ChapterService();
