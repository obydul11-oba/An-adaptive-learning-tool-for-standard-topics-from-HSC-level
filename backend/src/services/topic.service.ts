import { levelToPracticeTier } from "../config/tierLabels.config.js";
import { Errors } from "../core/errors.js";
import { IQuestion } from "../models/question.model.js";
import { chapterRepository } from "../repositories/chapter.repository.js";
import { documentRepository } from "../repositories/document.repository.js";
import { knowledgeRepository } from "../repositories/knowledge.repository.js";
import { questionRepository } from "../repositories/question.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";
import { PracticeTier } from "../schemas/enums.js";
import { TopicQuestionsQuery } from "../schemas/learning.schema.js";
import { getSubjectModule } from "../subjects/registry.js";

function tierToLevel(tier: PracticeTier): 1 | 2 | 3 {
  if (tier === "CORE") return 1;
  if (tier === "STANDARD") return 2;
  return 3;
}

function toStudentQuestionDto(q: IQuestion, qTypeLabels: Map<string, string>) {
  const tier = levelToPracticeTier(q.level);
  return {
    id: String(q._id),
    type: q.qtype,
    typeLabelBn: qTypeLabels.get(q.qtype) ?? q.qtype,
    practiceTier: tier.practiceTier,
    tierLabelBn: tier.labelBn,
    questionBn: q.questionBn,
    optionsBn: q.options ?? null,
    cqParts: q.cqParts
      ? q.cqParts.map((p) => ({
          label: p.label,
          textBn: p.textBn,
          marks: p.marks,
          practiceTier: levelToPracticeTier(p.level).practiceTier,
        }))
      : null,
    marks: q.marks,
    sourcePages: q.source?.printedPages ?? [],
  };
}

export class TopicService {
  private async requireOwnedTopic(topicId: string, userId: string) {
    const topic = await topicRepository.findById(topicId);
    if (!topic) {
      throw Errors.notFound("TOPIC_NOT_FOUND", "টপিকটি খুঁজে পাওয়া যায়নি।");
    }
    const chapter = await chapterRepository.findById(topic.chapterId);
    if (!chapter) {
      throw Errors.notFound("TOPIC_NOT_FOUND", "টপিকটি খুঁজে পাওয়া যায়নি।");
    }
    const doc = await documentRepository.findByIdForUser(chapter.documentId, userId);
    if (!doc) {
      throw Errors.notFound("TOPIC_NOT_FOUND", "টপিকটি খুঁজে পাওয়া যায়নি।");
    }
    return { topic, chapter, doc };
  }

  async getTopicDetail(topicId: string, userId: string) {
    const { topic, chapter } = await this.requireOwnedTopic(topicId, userId);
    const chIdStr = String(chapter._id);
    const [knowledgeItems, deps, allTopics, qCountsMap] = await Promise.all([
      knowledgeRepository.findByTopicId(topicId),
      topicRepository.findDependenciesByChapterId(chIdStr),
      topicRepository.findByChapterId(chIdStr),
      questionRepository.countVerifiedGroupedByTopicAndLevel(chIdStr),
    ]);

    const topicMap = new Map(allTopics.map((t) => [String(t._id), t]));
    const prerequisites = deps
      .filter((d) => String(d.topicId) === topicId && d.kind === "PREREQUISITE")
      .map((d) => {
        const req = topicMap.get(String(d.requiresTopicId));
        return req ? { id: String(req._id), titleBn: req.titleBn } : null;
      })
      .filter((x): x is { id: string; titleBn: string } => x !== null);

    const tier = levelToPracticeTier(topic.complexityLevel);

    return {
      id: String(topic._id),
      chapterId: String(chapter._id),
      key: topic.key,
      titleBn: topic.titleBn,
      parent: topic.parentTopicId ? String(topic.parentTopicId) : null,
      pages: `${topic.printedStart}–${topic.printedEnd}`,
      summaryBn: topic.summaryBn,
      important: topic.isEssential,
      practiceTier: tier.practiceTier,
      tierLabelBn: tier.labelBn,
      pipelineStage: topic.pipelineStage,
      keyConcepts: knowledgeItems.map((k) => ({
        id: String(k._id),
        type: k.itemType,
        titleBn: k.titleBn,
        contentBn: k.contentBn,
        latex: k.latex,
        payload: k.payload,
        confidence: k.confidence,
        page: k.sourcePages?.printedPages?.[0] ?? topic.printedStart,
      })),
      prerequisites,
      questionCounts: qCountsMap.get(topicId) ?? { core: 0, standard: 0, advanced: 0 },
    };
  }

  async getTopicQuestions(topicId: string, userId: string, query: TopicQuestionsQuery) {
    const { doc } = await this.requireOwnedTopic(topicId, userId);
    const level = query.tier ? tierToLevel(query.tier) : undefined;

    const { items, nextCursor } = await questionRepository.findVerifiedByTopicPaginated(topicId, {
      level,
      qtype: query.type,
      limit: query.limit,
      cursor: query.cursor,
    });

    const subjectMod = getSubjectModule(doc.subjectCode);
    const qTypeLabels = new Map(subjectMod.questionTypes().map((q) => [q.code, q.labelBn]));

    return {
      items: items.map((q) => toStudentQuestionDto(q, qTypeLabels)),
      nextCursor,
    };
  }
}

export const topicService = new TopicService();
export { toStudentQuestionDto };
