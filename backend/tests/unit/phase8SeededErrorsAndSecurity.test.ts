import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VerificationAgent, VerificationRunOptions } from "../../src/agents/verification.agent.js";
import { IDocumentPage } from "../../src/models/documentPage.model.js";
import { RunConfigSchema } from "../../src/schemas/enums.js";
import { GeneratedItem } from "../../src/schemas/question.schema.js";
import { FakeLLMProvider } from "../../src/services/llm/fake.provider.js";
import { ModelRouter } from "../../src/services/llm/router.service.js";
import {
  injectSeededError,
  SeededErrorCase,
  seededErrorEvalService,
} from "../../src/services/seededErrorEval.service.js";
import { TopicVerificationContext } from "../../src/subjects/base.contract.js";

function collectTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (e.isFile() && e.name.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

describe("Phase 8: Seeded-Error Verification Evaluation & 3-Layer Architecture Enforcement", () => {
  it("achieves 100% detection and 0% false-approval rate on seeded Physics and Chemistry errors", async () => {
    const router = new ModelRouter({
      fake: new FakeLLMProvider(({ system, user }) => {
        if (system.includes("strict curriculum reviewer")) {
          return {
            supported: true,
            supportingQuote: "বল ও সমীকরণ সম্পর্কিত অধ্যায়াংশ।",
            answerMatchesQuestion: true,
            scientificCorrectness: true,
            scientificIssues: [],
            unsupportedClaims: [],
            levelFit: true,
            suggestedLevel: 2,
            bengaliQualityScore: 5,
            bengaliIssues: [],
            ambiguous: false,
            reason: "OK",
          };
        }
        // Blind re-solve
        const isMcq = user.includes('"MCQ"');
        return {
          finalAnswerNormalized: isMcq ? "m/s^2" : "10 N",
          numericValue: isMcq ? null : 10,
          unit: isMcq ? null : "N",
          selectedOptionIndex: isMcq ? 1 : null,
          briefReasoning: "Solved.",
        };
      }),
    });

    const verifier = new VerificationAgent(router);

    const page: IDocumentPage = {
      pdfIndex: 0,
      printedLabel: "১৫",
      pageClass: "TEXT_OK",
      method: "TEXT_LAYER",
      quality: "GOOD",
      qualityScore: 0.95,
      ocrConfidence: null,
      textDisplay: "বল ও সমীকরণ সম্পর্কিত অধ্যায়াংশ। F = ma এবং 4Fe + 3O2 -> 2Fe2O3।",
      textSearch: "বল ও সমীকরণ সম্পর্কিত অধ্যায়াংশ f ma এবং 4fe 3o2 2fe2o3",
      flags: {
        formulaRisk: false,
        tablePresent: false,
        hasVectorGraphics: false,
        legacyFont: false,
        replacementChar: false,
        oddRatio: 0,
        imgRatio: 0,
      },
      assets: {
        pageImagePath: null,
        figureCrops: [],
        formulaCrops: [],
        tables: [],
        headings: [],
        bilingualTerms: [],
        removedHeadersFooters: [],
      },
      contentHash: "h",
      extractionVersion: "v1",
    } as unknown as IDocumentPage;

    const makeOpts = (subjectCode: "physics" | "chemistry"): VerificationRunOptions => {
      const ctx: TopicVerificationContext = {
        documentId: "507f1f77bcf86cd799439011",
        topicId: "507f1f77bcf86cd799439012",
        topicTitleBn: "বল ও বিক্রিয়া",
        pageStart: 0,
        pageEnd: 1,
        usablePdfIndices: new Set([0]),
        formulaRiskPages: new Set(),
        topicPages: [
          {
            pdfIndex: 0,
            printedLabel: "১৫",
            textDisplay: page.textDisplay,
            textSearch: page.textSearch,
          },
        ],
        knowledgeItems: [],
        constants: {},
      };
      return {
        jobId: "507f1f77bcf86cd799439099",
        documentId: "507f1f77bcf86cd799439011",
        subjectCode,
        topicTitleBn: "বল ও বিক্রিয়া",
        allUsablePages: [page],
        topicPages: [page],
        existingQuestions: [],
        ctx,
        config: RunConfigSchema.parse({}),
        attempts: 0,
      };
    };

    const cleanNumerical: GeneratedItem = {
      qtype: "NUMERICAL",
      level: 2,
      subtopicKey: null,
      questionBn: "৫ kg ভরের বস্তুতে ২ m/s² ত্বরণ সৃষ্টি করতে কত বল লাগবে?",
      optionsBn: null,
      correctOption: null,
      cqParts: null,
      solution: {
        shortAnswerBn: "প্রয়োজনীয় বল ১০ N।",
        steps: [],
        finalAnswer: "১০ N",
        explanationBn: null,
        formulasUsed: ["F = m a"],
        textbookReference: { printedPages: ["১৫"], pdfIndices: [0], supportingQuote: null },
      },
      computation: {
        given: [
          { symbol: "m", value: 5, unit: "kg", labelBn: "ভর" },
          { symbol: "a", value: 2, unit: "m/s^2", labelBn: "ত্বরণ" },
        ],
        targetSymbol: "F",
        targetUnit: "N",
        expression: "m * a",
        expectedValue: 10,
        significantFigures: 2,
      },
      equation: null,
      source: { printedPages: ["১৫"], pdfIndices: [0], supportingQuote: "বল ও সমীকরণ সম্পর্কিত অধ্যায়াংশ" },
      marks: 2,
    };

    const cleanMcq: GeneratedItem = {
      qtype: "MCQ",
      level: 1,
      subtopicKey: null,
      questionBn: "ত্বরণের আন্তর্জাতিক একক কোনটি?",
      optionsBn: ["m/s", "m/s²", "N", "J"],
      correctOption: 1,
      cqParts: null,
      solution: {
        shortAnswerBn: "ত্বরণের একক m/s²।",
        steps: [],
        finalAnswer: "m/s²",
        explanationBn: null,
        formulasUsed: [],
        textbookReference: { printedPages: ["১৫"], pdfIndices: [0], supportingQuote: null },
      },
      computation: null,
      equation: null,
      source: { printedPages: ["১৫"], pdfIndices: [0], supportingQuote: null },
      marks: 1,
    };

    const cleanChem: GeneratedItem = {
      qtype: "EQUATION_BALANCING",
      level: 2,
      subtopicKey: null,
      questionBn: "Fe এবং O2 এর বিক্রিয়াটি সমতা কর।",
      optionsBn: null,
      correctOption: null,
      cqParts: null,
      solution: {
        shortAnswerBn: "4Fe + 3O2 -> 2Fe2O3",
        steps: [],
        finalAnswer: "4Fe + 3O2 -> 2Fe2O3",
        explanationBn: null,
        formulasUsed: [],
        textbookReference: { printedPages: ["১৫"], pdfIndices: [0], supportingQuote: null },
      },
      computation: null,
      equation: {
        reactants: ["Fe", "O2"],
        products: ["Fe2O3"],
        claimedCoefficients: [4, 3, 2],
        conditions: null,
        isIonic: false,
      },
      source: { printedPages: ["১৫"], pdfIndices: [0], supportingQuote: null },
      marks: 2,
    };

    const cases: SeededErrorCase[] = [
      { id: "clean-num", subjectCode: "physics", isErroneous: false, errorType: "clean", item: cleanNumerical, options: makeOpts("physics") },
      { id: "clean-mcq", subjectCode: "physics", isErroneous: false, errorType: "clean", item: cleanMcq, options: makeOpts("physics") },
      { id: "clean-chem", subjectCode: "chemistry", isErroneous: false, errorType: "clean", item: cleanChem, options: makeOpts("chemistry") },
      { id: "err-wrong-num", subjectCode: "physics", isErroneous: true, errorType: "wrong_number", item: injectSeededError(cleanNumerical, "wrong_number"), options: makeOpts("physics") },
      { id: "err-wrong-unit", subjectCode: "physics", isErroneous: true, errorType: "wrong_unit", item: injectSeededError(cleanNumerical, "wrong_unit"), options: makeOpts("physics") },
      { id: "err-wrong-prose", subjectCode: "physics", isErroneous: true, errorType: "wrong_prose_number", item: injectSeededError(cleanNumerical, "wrong_prose_number"), options: makeOpts("physics") },
      { id: "err-unknown-page", subjectCode: "physics", isErroneous: true, errorType: "unknown_page", item: injectSeededError(cleanNumerical, "unknown_page"), options: makeOpts("physics") },
      { id: "err-wrong-mcq", subjectCode: "physics", isErroneous: true, errorType: "wrong_mcq_option", item: injectSeededError(cleanMcq, "wrong_mcq_option"), options: makeOpts("physics") },
      { id: "err-injection", subjectCode: "physics", isErroneous: true, errorType: "prompt_injection_leak", item: injectSeededError(cleanMcq, "prompt_injection_leak"), options: makeOpts("physics") },
      { id: "err-unbalanced", subjectCode: "chemistry", isErroneous: true, errorType: "unbalanced_equation", item: injectSeededError(cleanChem, "unbalanced_equation"), options: makeOpts("chemistry") },
    ];

    const summary = await seededErrorEvalService.evaluateVerifier(verifier, cases);
    expect(summary.falseApprovalRate).toBe(0);
    expect(summary.errorDetectionRate).toBe(1);
    expect(summary.falseRejectionRate).toBe(0);
  });

  it("enforces strict 3-layer architecture and subject isolation import boundaries", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const files = collectTsFiles(srcRoot);

    for (const file of files) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");

      // 1. schemas/ imports nothing from models, repositories, services, controllers, routes
      if (rel.startsWith("schemas/")) {
        expect(content, `${rel} must not import upper layers`).not.toMatch(
          /from\s+["']\.\.\/(?:models|repositories|services|controllers|routes|agents|orchestration)\//
        );
      }

      // 2. Layer 1 (routes, controllers, middlewares) never imports Layer 3 (models, repositories)
      if (
        rel.startsWith("routes/") ||
        rel.startsWith("controllers/") ||
        rel.startsWith("middlewares/")
      ) {
        expect(content, `${rel} (Layer 1) must not import Layer 3 models/repositories`).not.toMatch(
          /from\s+["']\.\.\/(?:models|repositories)\//
        );
      }

      // 3. Layer 2 (services, agents, orchestration) never imports express or Layer 1 or runtime Mongoose *Model symbols
      if (
        rel.startsWith("services/") ||
        rel.startsWith("agents/") ||
        rel.startsWith("orchestration/")
      ) {
        expect(content, `${rel} (Layer 2) must not import express or Layer 1`).not.toMatch(
          /from\s+["'](?:express|\.\.\/(?:routes|controllers|middlewares)\/)/
        );
        expect(content, `${rel} (Layer 2) must not import runtime Mongoose *Model`).not.toMatch(
          /import\s+\{[^}]*\b\w+Model\b/
        );
      }

      // 4. Core never imports physics or chemistry directly (only subjects/registry or subjects/base.contract)
      if (!rel.startsWith("subjects/")) {
        expect(content, `${rel} must not import concrete subject physics/chemistry`).not.toMatch(
          /subjects\/(?:physics|chemistry)\//
        );
      }
    }
  });
});
