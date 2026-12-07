import { IDocumentPage } from "../models/documentPage.model.js";
import { IKnowledgeItem } from "../models/knowledgeItem.model.js";
import { ITopic } from "../models/topic.model.js";
import { TopicPlan } from "../schemas/prioritization.schema.js";
import { QType, RunConfig } from "../schemas/enums.js";
import {
  GeneratedItem,
  GenerationBatch,
  GenerationBatchSchema,
  SolutionDraft,
} from "../schemas/question.schema.js";
import { CheckResult, SolutionRepairResult, SolutionRepairSchema } from "../schemas/verification.schema.js";
import {
  formatTextbookPagesXml,
  promptLoaderService,
} from "../services/llm/promptLoader.service.js";
import { modelRouter, ModelRouter } from "../services/llm/router.service.js";
import { QuestionTypeSpec } from "../subjects/base.contract.js";
import { getSubjectModule } from "../subjects/registry.js";

export interface GenerationQuotaSlot {
  level: 1 | 2 | 3;
  qtype: QType;
  count: number;
}

export class GenerationAgent {
  constructor(private readonly router: ModelRouter = modelRouter) {}

  /**
   * Maps a TopicPlan's levelTargets into concrete (level, qtype, count) quota slots
   * using the subject module's question-type catalogue + optional over-generation buffer (~20%).
   */
  buildQuotaSlots(
    plan: TopicPlan,
    questionTypes: QuestionTypeSpec[],
    overgenBuffer = 0.2
  ): GenerationQuotaSlot[] {
    const slots: GenerationQuotaSlot[] = [];
    const totalWithBuffer = Math.ceil(plan.questionBudget * (1 + overgenBuffer));
    const scale = plan.questionBudget > 0 ? totalWithBuffer / plan.questionBudget : 1;

    const levels: Array<1 | 2 | 3> = [1, 2, 3];
    for (const lvl of levels) {
      const baseCount = plan.levelTargets[lvl];
      if (baseCount <= 0) continue;
      const count = Math.max(1, Math.round(baseCount * scale));

      // Choose appropriate subject-aware qtypes per level
      const hasNumerical = questionTypes.some((q) => q.code === "NUMERICAL" || q.code === "STOICHIOMETRY");
      const hasEqBalance = questionTypes.some((q) => q.code === "EQUATION_BALANCING");

      if (lvl === 1) {
        const mcqCount = Math.max(1, Math.floor(count * 0.5));
        slots.push({ level: 1, qtype: "MCQ", count: mcqCount });
        if (count - mcqCount > 0) {
          slots.push({ level: 1, qtype: "DEFINITION", count: count - mcqCount });
        }
      } else if (lvl === 2) {
        const mainType: QType = hasEqBalance ? "EQUATION_BALANCING" : hasNumerical ? "NUMERICAL" : "CONCEPTUAL";
        const firstHalf = Math.max(1, Math.ceil(count * 0.6));
        slots.push({ level: 2, qtype: mainType, count: firstHalf });
        if (count - firstHalf > 0) {
          slots.push({ level: 2, qtype: "CONCEPTUAL", count: count - firstHalf });
        }
      } else {
        const advType: QType = hasNumerical ? "NUMERICAL" : "ANALYTICAL";
        slots.push({ level: 3, qtype: advType, count });
      }
    }

    return slots;
  }

  async generateForTopic(params: {
    jobId: string;
    documentId: string;
    topic: ITopic;
    plan: TopicPlan;
    subjectCode: string;
    topicPages: IDocumentPage[];
    topicKnowledge: IKnowledgeItem[];
    prerequisiteKnowledge: IKnowledgeItem[];
    existingStems: string[];
    config: RunConfig;
    overrideSlots?: GenerationQuotaSlot[];
  }): Promise<GenerationBatch> {
    const subjectMod = getSubjectModule(params.subjectCode);
    const quota =
      params.overrideSlots ??
      this.buildQuotaSlots(params.plan, subjectMod.questionTypes());

    if (quota.length === 0) {
      return { items: [], skippedReasons: [] };
    }

    const textbookXml = formatTextbookPagesXml(
      params.topicPages.map((p) => ({
        pdfIndex: p.pdfIndex,
        printedLabel: p.printedLabel,
        text: p.textDisplay,
      }))
    );

    const prompt = await promptLoaderService.render("generation/generate.md.njk", {
      subjectName: subjectMod.nameEn,
      topicKey: params.topic.key,
      topicTitleBn: params.topic.titleBn,
      constantsJson: JSON.stringify(subjectMod.constants(), null, 2),
      knowledgeJson: JSON.stringify(
        params.topicKnowledge.map((k) => ({
          type: k.itemType,
          titleBn: k.titleBn,
          contentBn: k.contentBn,
          latex: k.latex,
          pages: k.sourcePages.printedPages,
        })),
        null,
        2
      ),
      prerequisitesJson: JSON.stringify(
        params.prerequisiteKnowledge.slice(0, 10).map((k) => ({
          titleBn: k.titleBn,
          contentBn: k.contentBn,
          latex: k.latex,
        })),
        null,
        2
      ),
      quotaJson: JSON.stringify(quota, null, 2),
      existingStemsJson: JSON.stringify(params.existingStems.slice(-30)),
      textbookXml,
      subjectOverlay: subjectMod.promptOverlay("generate"),
    });

    const res = await this.router.generateStructured({
      role: "generation",
      system: prompt.system,
      user: prompt.user,
      schema: GenerationBatchSchema,
      tracking: {
        jobId: params.jobId,
        documentId: params.documentId,
        topicId: String(params.topic._id),
        agent: "generation",
        node: "generate_items",
        promptName: prompt.name,
        promptVersion: prompt.version,
        maxCostUsd: params.config.maxCostUsd,
        modelOverrides: params.config.models,
      },
    });

    return res.parsed;
  }

  async repairSolution(params: {
    jobId: string;
    documentId: string;
    topicId: string;
    subjectCode: string;
    item: GeneratedItem;
    failedChecks: CheckResult[];
    topicPages: IDocumentPage[];
    config: RunConfig;
  }): Promise<{ repairedItem: GeneratedItem | null; mustRegenerate: boolean; reason: string }> {
    const subjectMod = getSubjectModule(params.subjectCode);
    const textbookXml = formatTextbookPagesXml(
      params.topicPages.map((p) => ({
        pdfIndex: p.pdfIndex,
        printedLabel: p.printedLabel,
        text: p.textDisplay,
      }))
    );

    const prompt = await promptLoaderService.render("generation/repair.md.njk", {
      subjectName: subjectMod.nameEn,
      questionJson: JSON.stringify({
        qtype: params.item.qtype,
        level: params.item.level,
        questionBn: params.item.questionBn,
        optionsBn: params.item.optionsBn,
        correctOption: params.item.correctOption,
        computation: params.item.computation,
        equation: params.item.equation,
      }),
      solutionJson: JSON.stringify(params.item.solution ?? params.item.cqParts),
      feedbackJson: JSON.stringify(
        params.failedChecks.map((c) => ({ check: c.checkName, details: c.details }))
      ),
      textbookXml,
      subjectOverlay: subjectMod.promptOverlay("repair"),
    });

    const res = await this.router.generateStructured({
      role: "language_repair",
      system: prompt.system,
      user: prompt.user,
      schema: SolutionRepairSchema,
      tracking: {
        jobId: params.jobId,
        documentId: params.documentId,
        topicId: params.topicId,
        agent: "generation",
        node: "repair_solution",
        promptName: prompt.name,
        promptVersion: prompt.version,
        maxCostUsd: params.config.maxCostUsd,
        modelOverrides: params.config.models,
      },
    });

    const repair: SolutionRepairResult = res.parsed;
    if (repair.action === "REGENERATE" || !params.item.solution) {
      return {
        repairedItem: null,
        mustRegenerate: true,
        reason: repair.reason || "Solution repair requested full regeneration",
      };
    }

    const updatedSolution: SolutionDraft = {
      ...params.item.solution,
      shortAnswerBn: repair.shortAnswerBn ?? params.item.solution.shortAnswerBn,
      finalAnswer:
        repair.finalAnswer !== undefined ? repair.finalAnswer : params.item.solution.finalAnswer,
      explanationBn:
        repair.explanationBn !== undefined
          ? repair.explanationBn
          : params.item.solution.explanationBn,
      formulasUsed: repair.formulasUsed ?? params.item.solution.formulasUsed,
      steps:
        repair.steps?.map((st) => ({
          titleBn: st.titleBn,
          bodyBn: st.bodyBn,
          latex: st.latex ?? null,
        })) ?? params.item.solution.steps,
    };

    return {
      repairedItem: { ...params.item, solution: updatedSolution },
      mustRegenerate: false,
      reason: repair.reason,
    };
  }
}

export const generationAgent = new GenerationAgent();
