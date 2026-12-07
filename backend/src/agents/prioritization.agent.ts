import { withTransaction } from "../config/db.js";
import { IDocumentPage } from "../models/documentPage.model.js";
import { IKnowledgeItem } from "../models/knowledgeItem.model.js";
import { ITopic } from "../models/topic.model.js";
import { ITopicDependency } from "../models/topicDependency.model.js";
import { knowledgeRepository } from "../repositories/knowledge.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";
import { RunConfig } from "../schemas/enums.js";
import {
  PrioritizationRubricOutputSchema,
  TopicRubricItem,
} from "../schemas/prioritization.schema.js";
import { estimateTokens } from "../services/chunking.service.js";
import { promptLoaderService } from "../services/llm/promptLoader.service.js";
import { modelRouter, ModelRouter } from "../services/llm/router.service.js";
import { getSubjectModule } from "../subjects/registry.js";

export interface RawTopicFeatures {
  topicId: string;
  topicKey: string;
  F1_formulaLoad: number;
  F2_derivationSignals: number;
  F3_quantitativeDemand: number;
  F4_conceptIntegration: number;
  F7_contentDensity: number;
  F8_representationLoad: number;
  pageShare: number;
  headingProminence: number;
  keyItemCount: number;
  summaryBoxHit: number;
  exerciseHints: number;
  dagInDegree: number;
  tokenCount: number;
}

export interface AnalyzedTopicResult {
  topicId: string;
  topicKey: string;
  complexityScore: number;
  complexityLevel: 1 | 2 | 3;
  complexityFeatures: Record<string, number>;
  importanceScore: number;
  isEssential: boolean;
  tokenCount: number;
  justification: string;
}

const DERIVATION_SIGNAL_RE =
  /(?:প্রমাণ|প্রতিপাদন|সমীকরণ থেকে|অন্তরীকরণ|সমাকলন|dx|dt|dy|∫|∑|log|ln|sin|cos|tan|ভেক্টর)/gi;
const NUMERICAL_TOKEN_RE = /\d+(?:\.\d+)?\s*(?:m\/s|kg|N|J|W|mol|L|Pa|V|A|Hz|K|°C)/g;
const SUMMARY_BOX_RE = /(?:সারসংক্ষেপ|মনে রাখবে|গুরুত্বপূর্ণ সূত্র|এক নজরে|Summary|Key Points)/i;
const EXERCISE_MARKER_RE = /(?:অনুশীলনী|বহুনির্বাচনি|সৃজনশীল|Exercise|MCQ|CQ)/i;

function minMaxNormalize(values: number[]): number[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) {
    return values.map((v) => (v > 0 ? 0.5 : 0));
  }
  return values.map((v) => Number(((v - min) / (max - min)).toFixed(4)));
}

function computeTransitivePrereqDepth(
  topicId: string,
  prereqAdj: Map<string, string[]>
): number {
  const visited = new Set<string>();
  const dfs = (curr: string): number => {
    const parents = prereqAdj.get(curr) ?? [];
    let maxD = 0;
    for (const p of parents) {
      if (visited.has(p)) continue;
      visited.add(p);
      maxD = Math.max(maxD, 1 + dfs(p));
    }
    return maxD;
  };
  return dfs(topicId);
}

export class PrioritizationAgent {
  constructor(private readonly router: ModelRouter = modelRouter) {}

  extractDeterministicFeatures(params: {
    topics: ITopic[];
    dependencies: ITopicDependency[];
    knowledgeItems: IKnowledgeItem[];
    usablePages: IDocumentPage[];
  }): RawTopicFeatures[] {
    const { topics, dependencies, knowledgeItems, usablePages } = params;

    const totalPages = Math.max(1, usablePages.length);
    const summaryTextAll = usablePages
      .filter((p) => SUMMARY_BOX_RE.test(p.textDisplay))
      .map((p) => p.textSearch)
      .join(" ");
    const exerciseTextAll = usablePages
      .filter((p) => EXERCISE_MARKER_RE.test(p.textDisplay))
      .map((p) => p.textSearch)
      .join(" ");

    const prereqOut = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    for (const d of dependencies) {
      const tId = String(d.topicId);
      const rId = String(d.requiresTopicId);
      if (d.kind === "PREREQUISITE") {
        const list = prereqOut.get(tId) ?? [];
        list.push(rId);
        prereqOut.set(tId, list);
        inDegree.set(rId, (inDegree.get(rId) ?? 0) + 1);
      }
    }

    return topics.map((topic) => {
      const tId = String(topic._id);
      const topicPages = usablePages.filter(
        (p) => p.pdfIndex >= topic.pageStart && p.pdfIndex <= topic.pageEnd
      );
      const pageCount = Math.max(1, topicPages.length);
      const combinedText = topicPages.map((p) => p.textDisplay).join("\n");
      const tokenCount = Math.max(1, estimateTokens(combinedText));

      const topicKnowledge = knowledgeItems.filter((k) => String(k.topicId) === tId);
      const formulasAndReactions = topicKnowledge.filter(
        (k) => k.itemType === "FORMULA" || k.itemType === "REACTION"
      );
      const examples = topicKnowledge.filter((k) => k.itemType === "EXAMPLE");
      const tablesAndFigs = topicKnowledge.filter(
        (k) => k.itemType === "TABLE" || k.itemType === "FIGURE" || k.itemType === "REACTION"
      );
      const keyItems = topicKnowledge.filter((k) =>
        ["DEFINITION", "LAW", "PRINCIPLE", "FORMULA", "REACTION"].includes(k.itemType)
      );

      const derivHits = combinedText.match(DERIVATION_SIGNAL_RE)?.length ?? 0;
      const numHits = combinedText.match(NUMERICAL_TOKEN_RE)?.length ?? 0;
      const numericalExamples = examples.filter((e) => /\d/.test(e.contentBn)).length;

      const pageTables = topicPages.reduce((s, p) => s + (p.assets?.tables?.length ?? 0), 0);
      const pageFigs = topicPages.reduce((s, p) => s + (p.assets?.figureCrops?.length ?? 0), 0);

      const dagDepth = computeTransitivePrereqDepth(tId, prereqOut);
      const outDeg = (prereqOut.get(tId) ?? []).length;

      // Importance signals
      const titleTokens = topic.titleBn
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3);

      const summaryBoxHit =
        summaryTextAll && titleTokens.some((w) => summaryTextAll.includes(w.toLowerCase())) ? 1 : 0;
      const exerciseMatchCount = exerciseTextAll
        ? titleTokens.filter((w) => exerciseTextAll.includes(w.toLowerCase())).length
        : 0;

      const headingProminence = topic.parentTopicId ? 0.5 : 1.0;

      return {
        topicId: tId,
        topicKey: topic.key,
        F1_formulaLoad: formulasAndReactions.length + topicPages.filter((p) => p.flags.formulaRisk).length * 0.5,
        F2_derivationSignals: derivHits,
        F3_quantitativeDemand: numericalExamples * 2 + numHits * 0.25,
        F4_conceptIntegration: outDeg + dagDepth,
        F7_contentDensity: tokenCount / pageCount,
        F8_representationLoad: tablesAndFigs.length + pageTables + pageFigs,
        pageShare: pageCount / totalPages,
        headingProminence,
        keyItemCount: keyItems.length,
        summaryBoxHit,
        exerciseHints: exerciseMatchCount,
        dagInDegree: inDegree.get(tId) ?? 0,
        tokenCount,
      };
    });
  }

  async analyzeAndPersist(params: {
    jobId: string;
    documentId: string;
    chapterId: string;
    subjectCode: string;
    usablePages: IDocumentPage[];
    config: RunConfig;
    essentialThreshold?: number;
  }): Promise<AnalyzedTopicResult[]> {
    const {
      jobId,
      documentId,
      chapterId,
      subjectCode,
      usablePages,
      config,
      essentialThreshold = 0.5,
    } = params;

    const topics = await topicRepository.findByChapterId(chapterId);
    if (topics.length === 0) return [];

    const [dependencies, knowledgeItems] = await Promise.all([
      topicRepository.findDependenciesByChapterId(chapterId),
      knowledgeRepository.findByChapterId(chapterId),
    ]);

    const subjectMod = getSubjectModule(subjectCode);
    const rubric = subjectMod.complexityRubric();
    const rawFeatures = this.extractDeterministicFeatures({
      topics,
      dependencies,
      knowledgeItems,
      usablePages,
    });

    // Single batched LLM rubric call across all topics (PDF §14.3)
    const compactTopics = topics.map((t, idx) => {
      const f = rawFeatures[idx]!;
      return {
        topicKey: t.key,
        titleBn: t.titleBn,
        summaryBn: t.summaryBn,
        measured: {
          formulaCount: f.F1_formulaLoad,
          quantitativeSignals: f.F3_quantitativeDemand,
          prerequisitesCount: f.F4_conceptIntegration,
          representationCount: f.F8_representationLoad,
        },
      };
    });

    const prompt = await promptLoaderService.render("prioritization/rubric.md.njk", {
      subjectName: subjectMod.nameEn,
      abstractionAnchors: (rubric.llmAnchorExamples.abstraction ?? []).join(" | "),
      reasoningAnchors: (rubric.llmAnchorExamples.reasoning ?? []).join(" | "),
      topicsPayloadJson: JSON.stringify(compactTopics, null, 2),
    });

    const rubricRes = await this.router.generateStructured({
      role: "prioritization",
      system: prompt.system,
      user: prompt.user,
      schema: PrioritizationRubricOutputSchema,
      tracking: {
        jobId,
        documentId,
        agent: "prioritization",
        node: "analyze_topics",
        promptName: prompt.name,
        promptVersion: prompt.version,
        maxCostUsd: config.maxCostUsd,
        modelOverrides: config.models,
      },
    });

    const rubricByKey = new Map<string, TopicRubricItem>();
    for (const item of rubricRes.parsed.topics) {
      rubricByKey.set(item.topicKey, item);
    }

    // Normalize F1..F8 within chapter [0..1]
    const f1Norm = minMaxNormalize(rawFeatures.map((f) => f.F1_formulaLoad));
    const f2Raw = rawFeatures.map((f) => {
      const llm = rubricByKey.get(f.topicKey);
      return f.F2_derivationSignals + (llm?.derivationDepth ?? 0) * 3;
    });
    const f2Norm = minMaxNormalize(f2Raw);
    const f3Norm = minMaxNormalize(rawFeatures.map((f) => f.F3_quantitativeDemand));
    const f4Norm = minMaxNormalize(rawFeatures.map((f) => f.F4_conceptIntegration));
    const f5Norm = rawFeatures.map((f) => {
      const llm = rubricByKey.get(f.topicKey);
      return Number((((llm?.abstraction ?? 3) - 1) / 4).toFixed(4));
    });
    const f6Norm = rawFeatures.map((f) => {
      const llm = rubricByKey.get(f.topicKey);
      return Number((((llm?.reasoning ?? 3) - 1) / 4).toFixed(4));
    });
    const f7Norm = minMaxNormalize(rawFeatures.map((f) => f.F7_contentDensity));
    const f8Norm = minMaxNormalize(rawFeatures.map((f) => f.F8_representationLoad));

    // Normalize importance signals separately (PDF §14.4)
    const pageShareNorm = minMaxNormalize(rawFeatures.map((f) => f.pageShare));
    const keyItemsNorm = minMaxNormalize(rawFeatures.map((f) => f.keyItemCount));
    const exerciseNorm = minMaxNormalize(
      rawFeatures.map((f) => {
        const llm = rubricByKey.get(f.topicKey);
        return f.exerciseHints + (llm?.exerciseItemCount ?? 0);
      })
    );
    const inDegNorm = minMaxNormalize(rawFeatures.map((f) => f.dagInDegree));

    const w = rubric.weights;
    const [tLow, tHigh] = rubric.thresholds;

    const results: AnalyzedTopicResult[] = rawFeatures.map((f, i) => {
      const features: Record<string, number> = {
        F1: f1Norm[i] ?? 0,
        F2: f2Norm[i] ?? 0,
        F3: f3Norm[i] ?? 0,
        F4: f4Norm[i] ?? 0,
        F5: f5Norm[i] ?? 0.5,
        F6: f6Norm[i] ?? 0.5,
        F7: f7Norm[i] ?? 0,
        F8: f8Norm[i] ?? 0,
      };

      const weightedSum =
        (w.F1 ?? 0.15) * features.F1! +
        (w.F2 ?? 0.15) * features.F2! +
        (w.F3 ?? 0.15) * features.F3! +
        (w.F4 ?? 0.15) * features.F4! +
        (w.F5 ?? 0.15) * features.F5! +
        (w.F6 ?? 0.15) * features.F6! +
        (w.F7 ?? 0.05) * features.F7! +
        (w.F8 ?? 0.05) * features.F8!;

      const complexityScore = Number(Math.max(0, Math.min(1, weightedSum)).toFixed(4));
      const complexityLevel: 1 | 2 | 3 =
        complexityScore < tLow ? 1 : complexityScore <= tHigh ? 2 : 3;

      // Importance score (independent of complexity)
      const importanceRaw =
        0.2 * (pageShareNorm[i] ?? 0) +
        0.1 * f.headingProminence +
        0.25 * (keyItemsNorm[i] ?? 0) +
        0.15 * f.summaryBoxHit +
        0.15 * (exerciseNorm[i] ?? 0) +
        0.15 * (inDegNorm[i] ?? 0);

      const importanceScore = Number(Math.max(0, Math.min(1, importanceRaw)).toFixed(4));
      const isEssential = importanceScore >= essentialThreshold;
      const justification = rubricByKey.get(f.topicKey)?.justification ?? "";

      return {
        topicId: f.topicId,
        topicKey: f.topicKey,
        complexityScore,
        complexityLevel,
        complexityFeatures: features,
        importanceScore,
        isEssential,
        tokenCount: f.tokenCount,
        justification,
      };
    });

    await withTransaction(async (session) => {
      for (const r of results) {
        await topicRepository.updateAnalysisFields(
          r.topicId,
          {
            complexityScore: r.complexityScore,
            complexityLevel: r.complexityLevel,
            complexityFeatures: r.complexityFeatures,
            rubricJustification: r.justification || null,
            importanceScore: r.importanceScore,
            isEssential: r.isEssential,
          },
          session
        );
      }
    });

    return results;
  }
}

export const prioritizationAgent = new PrioritizationAgent();
