import { describe, expect, it } from "vitest";
import { DeterministicPlannerService, PlannerTopicInput } from "../../src/agents/planner.service.js";
import { levelToPracticeTier } from "../../src/config/tierLabels.config.js";
import { RunConfigSchema } from "../../src/schemas/enums.js";

describe("Phase 4: Deterministic Planner & Student Tier Labels", () => {
  const planner = new DeterministicPlannerService();

  it("maps internal levels 1..3 strictly to positive student-facing tiers", () => {
    expect(levelToPracticeTier(1).practiceTier).toBe("CORE");
    expect(levelToPracticeTier(2).practiceTier).toBe("STANDARD");
    expect(levelToPracticeTier(3).practiceTier).toBe("ADVANCED");
  });

  it("respects topological prerequisite ordering and breaks ties by essential, importance desc, complexity asc", () => {
    const topics: PlannerTopicInput[] = [
      {
        topicId: "t_adv",
        topicKey: "2.2",
        complexityScore: 0.8,
        complexityLevel: 3,
        importanceScore: 0.95,
        isEssential: true,
        tokenCount: 1200,
        position: 0,
      },
      {
        topicId: "t_base",
        topicKey: "2.1",
        complexityScore: 0.25,
        complexityLevel: 1,
        importanceScore: 0.6,
        isEssential: true,
        tokenCount: 600,
        position: 1,
      },
      {
        topicId: "t_opt",
        topicKey: "2.3",
        complexityScore: 0.4,
        complexityLevel: 2,
        importanceScore: 0.3,
        isEssential: false,
        tokenCount: 400,
        position: 2,
      },
    ];

    const config = RunConfigSchema.parse({});
    const { plans, coverage } = planner.buildPlan({
      topics,
      dependencies: [
        { topicId: "t_adv", requiresTopicId: "t_base", kind: "PREREQUISITE" },
      ],
      config,
    });

    // t_base MUST rank before t_adv despite t_adv having higher importance
    expect(plans.map((p) => p.topicKey)).toEqual(["2.1", "2.2", "2.3"]);
    expect(coverage.coverageRatio).toBe(1);
    expect(coverage.uncoveredEssentialKeys).toEqual([]);

    // Essential L3 topic gets at least 1 L1, 1 L2, and 1 L3
    const advPlan = plans.find((p) => p.topicKey === "2.2")!;
    expect(advPlan.questionBudget).toBeGreaterThanOrEqual(3);
    expect(advPlan.levelTargets[1]).toBeGreaterThanOrEqual(1);
    expect(advPlan.levelTargets[2]).toBeGreaterThanOrEqual(1);
    expect(advPlan.levelTargets[3]).toBeGreaterThanOrEqual(1);
    expect(
      advPlan.levelTargets[1] + advPlan.levelTargets[2] + advPlan.levelTargets[3]
    ).toBe(advPlan.questionBudget);
  });

  it("never drops an essential topic even under minimum budgets and stays deterministic across runs", () => {
    const topics: PlannerTopicInput[] = [
      {
        topicId: "t1",
        topicKey: "1.1",
        complexityScore: 0.2,
        complexityLevel: 1,
        importanceScore: 0.55,
        isEssential: true,
        tokenCount: 150,
        position: 0,
      },
      {
        topicId: "t2",
        topicKey: "1.2",
        complexityScore: 0.78,
        complexityLevel: 3,
        importanceScore: 0.7,
        isEssential: true,
        tokenCount: 1400,
        position: 1,
      },
    ];

    const pocConfig = RunConfigSchema.parse({ questionsPerTopic: 5 });
    const run1 = planner.buildPlan({ topics, dependencies: [], config: pocConfig });
    const run2 = planner.buildPlan({ topics, dependencies: [], config: pocConfig });

    expect(run1).toEqual(run2);
    for (const p of run1.plans) {
      expect(p.questionBudget).toBe(5);
      expect(p.levelTargets[1] + p.levelTargets[2] + p.levelTargets[3]).toBe(5);
    }

    const dynConfig = RunConfigSchema.parse({ questionsPerTopic: null });
    const dyn = planner.buildPlan({
      topics,
      dependencies: [],
      config: dynConfig,
      options: { minQuestionsDynamic: 2, minQuestionsPerEssential: 3, baseQuestions: 4 },
    });
    expect(dyn.plans.every((p) => p.questionBudget >= 3)).toBe(true);
    expect(dyn.coverage.coveredEssentialTopics).toBe(2);
  });
});
