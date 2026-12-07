import { withTransaction } from "../config/db.js";
import { ITopicDependency } from "../models/topicDependency.model.js";
import { topicRepository } from "../repositories/topic.repository.js";
import { RunConfig } from "../schemas/enums.js";
import { CoverageReport, TopicPlan } from "../schemas/prioritization.schema.js";

export interface PlannerTopicInput {
  topicId: string;
  topicKey: string;
  complexityScore: number;
  complexityLevel: 1 | 2 | 3;
  importanceScore: number;
  isEssential: boolean;
  tokenCount: number;
  position: number;
}

export interface PlannerDependencyInput {
  topicId: string;
  requiresTopicId: string;
  kind: "PREREQUISITE" | "RELATED";
}

export interface PlannerOptions {
  minQuestionsPerEssential?: number; // default 3
  minQuestionsDynamic?: number; // default 4
  maxQuestionsDynamic?: number; // default 12
  baseQuestions?: number; // default 6
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function median(nums: number[]): number {
  if (nums.length === 0) return 1;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/**
 * Deterministic Planner (PDF §14.7):
 * 1. Topologically orders topics (ties broken by importance DESC, complexity ASC, position ASC).
 * 2. Computes fixed (PoC) or dynamic question budgets with essential coverage floor.
 * 3. Allocates per-topic level targets matching chapter distribution while honoring essential floors.
 */
export class DeterministicPlannerService {
  buildPlan(params: {
    topics: PlannerTopicInput[];
    dependencies: PlannerDependencyInput[];
    config: RunConfig;
    options?: PlannerOptions;
  }): { plans: TopicPlan[]; coverage: CoverageReport } {
    const { topics, dependencies, config, options = {} } = params;
    if (topics.length === 0) {
      return {
        plans: [],
        coverage: {
          totalTopics: 0,
          essentialTopics: 0,
          coveredEssentialTopics: 0,
          coverageRatio: 1,
          uncoveredEssentialKeys: [],
          chapterLevelTotals: { 1: 0, 2: 0, 3: 0 },
        },
      };
    }

    const minEssential = options.minQuestionsPerEssential ?? 3;
    const minDyn = options.minQuestionsDynamic ?? 4;
    const maxDyn = options.maxQuestionsDynamic ?? 12;
    const baseQ = options.baseQuestions ?? 6;

    // 1. Topological sort (Kahn's algorithm) with deterministic priority tie-breaking
    const byId = new Map<string, PlannerTopicInput>();
    const inDegree = new Map<string, number>();
    const dependents = new Map<string, string[]>();

    for (const t of topics) {
      byId.set(t.topicId, t);
      inDegree.set(t.topicId, 0);
      dependents.set(t.topicId, []);
    }

    for (const d of dependencies) {
      if (d.kind !== "PREREQUISITE" || d.topicId === d.requiresTopicId) continue;
      if (!byId.has(d.topicId) || !byId.has(d.requiresTopicId)) continue;
      // requiresTopicId -> topicId
      dependents.get(d.requiresTopicId)!.push(d.topicId);
      inDegree.set(d.topicId, (inDegree.get(d.topicId) ?? 0) + 1);
    }

    const comparePriority = (a: PlannerTopicInput, b: PlannerTopicInput): number => {
      if (a.isEssential !== b.isEssential) return a.isEssential ? -1 : 1;
      if (b.importanceScore !== a.importanceScore) return b.importanceScore - a.importanceScore;
      if (a.complexityScore !== b.complexityScore) return a.complexityScore - b.complexityScore;
      return a.position - b.position;
    };

    const available: PlannerTopicInput[] = topics
      .filter((t) => (inDegree.get(t.topicId) ?? 0) === 0)
      .sort(comparePriority);

    const ordered: PlannerTopicInput[] = [];
    const placed = new Set<string>();

    while (ordered.length < topics.length) {
      let next = available.shift();
      if (!next) {
        // Fallback if an external input unexpectedly has a cycle: pick remaining highest-priority topic
        next = topics.filter((t) => !placed.has(t.topicId)).sort(comparePriority)[0];
        if (!next) break;
      }
      if (placed.has(next.topicId)) continue;
      placed.add(next.topicId);
      ordered.push(next);

      for (const depId of dependents.get(next.topicId) ?? []) {
        if (placed.has(depId)) continue;
        const newDeg = Math.max(0, (inDegree.get(depId) ?? 1) - 1);
        inDegree.set(depId, newDeg);
        if (newDeg === 0) {
          const depTopic = byId.get(depId);
          if (depTopic) {
            available.push(depTopic);
            available.sort(comparePriority);
          }
        }
      }
    }

    // 2. Budget allocation
    const medTokens = Math.max(1, median(ordered.map((t) => t.tokenCount)));
    const dist = config.levelDistribution;

    const plans: TopicPlan[] = ordered.map((t, idx) => {
      let budget: number;
      if (config.questionsPerTopic !== null && config.questionsPerTopic !== undefined) {
        budget = config.questionsPerTopic;
      } else {
        const densityFactor = clamp(t.tokenCount / medTokens, 0.75, 1.35);
        budget = clamp(
          Math.round(baseQ * (0.5 + t.importanceScore) * densityFactor),
          minDyn,
          maxDyn
        );
      }

      if (t.isEssential && budget < minEssential) {
        budget = minEssential;
      }

      const levelTargets = this.allocateLevelTargets(t, budget, dist);

      return {
        topicKey: t.topicKey,
        topicId: t.topicId,
        priorityRank: idx + 1,
        essential: t.isEssential,
        questionBudget: budget,
        levelTargets,
      };
    });

    const chapterLevelTotals = { 1: 0, 2: 0, 3: 0 };
    let essentialTopics = 0;
    let coveredEssentialTopics = 0;
    const uncoveredEssentialKeys: string[] = [];

    for (const p of plans) {
      chapterLevelTotals[1] += p.levelTargets[1];
      chapterLevelTotals[2] += p.levelTargets[2];
      chapterLevelTotals[3] += p.levelTargets[3];
      if (p.essential) {
        essentialTopics++;
        if (p.questionBudget >= minEssential) {
          coveredEssentialTopics++;
        } else {
          uncoveredEssentialKeys.push(p.topicKey);
        }
      }
    }

    return {
      plans,
      coverage: {
        totalTopics: plans.length,
        essentialTopics,
        coveredEssentialTopics,
        coverageRatio:
          essentialTopics > 0 ? Number((coveredEssentialTopics / essentialTopics).toFixed(4)) : 1,
        uncoveredEssentialKeys,
        chapterLevelTotals,
      },
    };
  }

  private allocateLevelTargets(
    topic: PlannerTopicInput,
    budget: number,
    chapterDist: { 1: number; 2: number; 3: number }
  ): { 1: number; 2: number; 3: number } {
    if (budget <= 0) return { 1: 0, 2: 0, 3: 0 };

    // Blend chapter target distribution with topic-level skew (PDF §14.7 step 4)
    const skew =
      topic.complexityLevel === 1
        ? { 1: 0.65, 2: 0.25, 3: 0.1 }
        : topic.complexityLevel === 2
          ? { 1: 0.45, 2: 0.4, 3: 0.15 }
          : { 1: 0.25, 2: 0.4, 3: 0.35 };

    const w1 = (chapterDist[1] + skew[1]) / 2;
    const w2 = (chapterDist[2] + skew[2]) / 2;
    const w3 = (chapterDist[3] + skew[3]) / 2;
    const wSum = Math.max(0.0001, w1 + w2 + w3);

    const targets: { 1: number; 2: number; 3: number } = {
      1: Math.floor((budget * w1) / wSum),
      2: Math.floor((budget * w2) / wSum),
      3: Math.floor((budget * w3) / wSum),
    };

    // Enforce essential guarantees before distributing remaining remainder slots
    if (topic.isEssential) {
      if (targets[1] < 1) targets[1] = 1;
      if (budget >= 2 && targets[2] < 1) targets[2] = 1;
      if (topic.complexityLevel === 3 && budget >= 3 && targets[3] < 1) {
        targets[3] = 1;
      }
    } else if (topic.complexityLevel === 3 && targets[1] < 1 && budget >= 2) {
      // Keep an "entry" L1 question for non-essential L3 topics too when budget allows
      targets[1] = 1;
    }

    // Rebalance if floors pushed sum above budget
    let sum = targets[1] + targets[2] + targets[3];
    while (sum > budget) {
      if (targets[3] > (topic.isEssential && topic.complexityLevel === 3 ? 1 : 0)) {
        targets[3]--;
      } else if (targets[2] > (topic.isEssential && budget >= 2 ? 1 : 0)) {
        targets[2]--;
      } else if (targets[1] > 0) {
        targets[1]--;
      }
      sum = targets[1] + targets[2] + targets[3];
    }

    // Distribute remaining slots by largest fractional deficit relative to blended weights
    const desired = {
      1: (budget * w1) / wSum,
      2: (budget * w2) / wSum,
      3: (budget * w3) / wSum,
    };

    while (sum < budget) {
      const diffs: Array<{ lvl: 1 | 2 | 3; diff: number }> = [
        { lvl: 1, diff: desired[1] - targets[1] },
        { lvl: 2, diff: desired[2] - targets[2] },
        { lvl: 3, diff: desired[3] - targets[3] },
      ];
      diffs.sort((a, b) => b.diff - a.diff);
      targets[diffs[0]!.lvl]++;
      sum++;
    }

    return targets;
  }

  async planAndPersist(params: {
    chapterId: string;
    analyzedTopics: Array<{
      topicId: string;
      topicKey: string;
      complexityScore: number;
      complexityLevel: 1 | 2 | 3;
      importanceScore: number;
      isEssential: boolean;
      tokenCount: number;
    }>;
    config: RunConfig;
    options?: PlannerOptions;
  }): Promise<{ plans: TopicPlan[]; coverage: CoverageReport }> {
    const [dbTopics, deps] = await Promise.all([
      topicRepository.findByChapterId(params.chapterId),
      topicRepository.findDependenciesByChapterId(params.chapterId),
    ]);

    const posMap = new Map(dbTopics.map((t) => [String(t._id), t.position]));
    const plannerInputs: PlannerTopicInput[] = params.analyzedTopics.map((a) => ({
      ...a,
      position: posMap.get(a.topicId) ?? 0,
    }));

    const depInputs: PlannerDependencyInput[] = deps.map((d: ITopicDependency) => ({
      topicId: String(d.topicId),
      requiresTopicId: String(d.requiresTopicId),
      kind: d.kind,
    }));

    const result = this.buildPlan({
      topics: plannerInputs,
      dependencies: depInputs,
      config: params.config,
      options: params.options,
    });

    await withTransaction(async (session) => {
      for (const p of result.plans) {
        await topicRepository.updatePlanFields(
          p.topicId,
          {
            priorityRank: p.priorityRank,
            questionBudget: p.questionBudget,
            levelTargets: p.levelTargets,
          },
          session
        );
      }
    });

    return result;
  }
}

export const plannerService = new DeterministicPlannerService();
