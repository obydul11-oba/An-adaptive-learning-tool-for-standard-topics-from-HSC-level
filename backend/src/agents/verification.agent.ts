import { IDocumentPage } from "../models/documentPage.model.js";
import { computeQuestionContentHash } from "../repositories/question.repository.js";
import { RunConfig } from "../schemas/enums.js";
import { GeneratedItem, GeneratedItemSchema } from "../schemas/question.schema.js";
import {
  BlindSolveSchema,
  CheckResult,
  JudgeReportSchema,
  VerificationDecision,
} from "../schemas/verification.schema.js";
import {
  formatTextbookPagesXml,
  promptLoaderService,
} from "../services/llm/promptLoader.service.js";
import { modelRouter, ModelRouter } from "../services/llm/router.service.js";
import { jaccardBigrams } from "../services/pageQuality.service.js";
import { retrievalService } from "../services/retrieval.service.js";
import { bnDigitsToAscii, textNormalizerService } from "../services/textNormalizer.service.js";
import { TopicVerificationContext } from "../subjects/base.contract.js";
import { getSubjectModule } from "../subjects/registry.js";
import { buildPageLabelIndex, resolvePrintedLabel } from "./understanding.agent.js";

const BLIND_SOLVE_TYPES = new Set([
  "MCQ",
  "NUMERICAL",
  "FORMULA_APPLICATION",
  "STOICHIOMETRY",
  "ANALYTICAL",
]);

const INJECTION_LEAK_RE =
  /(?:ignore previous instructions|system prompt|as an ai language model|https?:\/\/)/i;

export interface VerificationRunOptions {
  jobId: string;
  documentId: string;
  subjectCode: string;
  topicTitleBn: string;
  allUsablePages: IDocumentPage[];
  topicPages: IDocumentPage[];
  existingQuestions: Array<{ questionBn: string; contentHash: string }>;
  ctx: TopicVerificationContext;
  config: RunConfig;
  attempts: number;
  lowConfidenceFormulaPages?: Set<number>;
}

/**
 * Pure deterministic decision policy (V9, PDF §17.7).
 */
export function decideVerification(params: {
  checks: CheckResult[];
  attempts: number;
  maxAttempts: number;
  hasLowConfidenceFormulaPage?: boolean;
}): VerificationDecision {
  const { checks, attempts, maxAttempts, hasLowConfidenceFormulaPage = false } = params;

  const failedHard = checks.filter((c) => !c.passed && c.severity === "HARD");
  const failedSoft = checks.filter((c) => !c.passed && c.severity === "SOFT");

  if (
    failedHard.some(
      (c) => c.checkName === "DUPLICATE_CHECK" || c.checkName === "INJECTION_LEAK"
    )
  ) {
    return "REJECTED";
  }

  // Judge vs deterministic conflict or low-confidence formula page requires human review
  const detNumericPassed = checks.some(
    (c) => c.checkName === "NUMERIC_RECOMPUTE" && c.passed
  );
  const judgeSciFailed = checks.some(
    (c) => c.checkName === "A_SCIENTIFIC_CORRECTNESS" && !c.passed
  );
  if (detNumericPassed && judgeSciFailed) {
    return "NEEDS_REVIEW";
  }

  if (failedHard.length > 0) {
    return attempts < maxAttempts ? "REGENERATE" : "NEEDS_REVIEW";
  }

  if (hasLowConfidenceFormulaPage) {
    return "NEEDS_REVIEW";
  }

  if (failedSoft.length > 0) {
    return attempts < maxAttempts ? "REPAIR" : "NEEDS_REVIEW";
  }

  return "APPROVED";
}

export class VerificationAgent {
  constructor(private readonly router: ModelRouter = modelRouter) {}

  runDeterministicChecks(
    item: GeneratedItem,
    opts: VerificationRunOptions
  ): { checks: CheckResult[]; resolvedPdfIndices: number[] } {
    const checks: CheckResult[] = [];
    const subjectMod = getSubjectModule(opts.subjectCode);

    // V0: Schema & Shape
    const parsed = GeneratedItemSchema.safeParse(item);
    checks.push({
      stage: "V0",
      checkName: "SCHEMA_SHAPE",
      verifierType: "DETERMINISTIC",
      passed: parsed.success,
      severity: "HARD",
      score: parsed.success ? 1 : 0,
      details: parsed.success ? {} : { issues: parsed.error.issues.slice(0, 5) },
      model: null,
    });
    if (!parsed.success) {
      return { checks, resolvedPdfIndices: [] };
    }

    // V1: Format rules
    let v1Passed = true;
    const v1Issues: string[] = [];
    if (item.qtype === "MCQ") {
      const uniqueOpts = new Set(
        (item.optionsBn ?? []).map((o) => textNormalizerService.normalizeSearch(o))
      );
      if (uniqueOpts.size !== 4) {
        v1Passed = false;
        v1Issues.push("MCQ options must be 4 distinct non-empty choices");
      }
      if (item.correctOption === null || item.correctOption < 0 || item.correctOption > 3) {
        v1Passed = false;
        v1Issues.push("MCQ correctOption must be 0..3");
      }
    } else if (item.qtype === "CQ") {
      const parts = item.cqParts ?? [];
      const marksSum = parts.reduce((s, p) => s + p.marks, 0);
      if (parts.length !== 4 || marksSum !== 10) {
        v1Passed = false;
        v1Issues.push(`CQ must have 4 parts summing to 10 marks (got ${marksSum})`);
      }
    } else if (!item.solution?.shortAnswerBn?.trim()) {
      v1Passed = false;
      v1Issues.push("Missing shortAnswerBn");
    }
    checks.push({
      stage: "V1",
      checkName: "FORMAT_RULES",
      verifierType: "DETERMINISTIC",
      passed: v1Passed,
      severity: "HARD",
      score: v1Passed ? 1 : 0,
      details: { issues: v1Issues },
      model: null,
    });

    // V2: Bengali language & injection leakage sanity
    const combinedBn = `${item.questionBn} ${item.solution?.shortAnswerBn ?? ""} ${
      item.cqParts?.map((p) => `${p.textBn} ${p.solution.shortAnswerBn}`).join(" ") ?? ""
    }`;

    if (INJECTION_LEAK_RE.test(combinedBn)) {
      checks.push({
        stage: "V2",
        checkName: "INJECTION_LEAK",
        verifierType: "DETERMINISTIC",
        passed: false,
        severity: "HARD",
        score: 0,
        details: { reason: "Detected leaked instructions or URL in generated text" },
        model: null,
      });
    } else {
      const hasReplacement = combinedBn.includes("\uFFFD");
      const hasBrokenHalant = /\u09CD(?:\s|$)/.test(combinedBn);
      const hasRepeatedStutter = /\b(\S{2,})\s+\1\s+\1\b/.test(combinedBn);
      const letters = Array.from(combinedBn).filter((c) => /\p{L}/u.test(c));
      const bnLetters = letters.filter((c) => /[\u0980-\u09FF]/.test(c));
      const bnRatio = letters.length > 0 ? bnLetters.length / letters.length : 0;
      const langOk = !hasReplacement && !hasBrokenHalant && !hasRepeatedStutter && bnRatio >= 0.25;

      checks.push({
        stage: "V2",
        checkName: "LANGUAGE_SANITY",
        verifierType: "DETERMINISTIC",
        passed: langOk,
        severity: "SOFT",
        score: Number(bnRatio.toFixed(3)),
        details: { hasReplacement, hasBrokenHalant, hasRepeatedStutter, bnRatio },
        model: null,
      });
    }

    // V3: Citation validity
    const labelIdx = buildPageLabelIndex(opts.allUsablePages);
    const resolvedPdfIndices: number[] = [];
    const unknownPages: string[] = [];

    for (const lbl of item.source.printedPages) {
      const idx = resolvePrintedLabel(lbl, labelIdx);
      if (idx === null) {
        unknownPages.push(lbl);
      } else {
        resolvedPdfIndices.push(idx);
      }
    }

    const inRange =
      resolvedPdfIndices.length > 0 &&
      resolvedPdfIndices.every(
        (idx) => idx >= opts.ctx.pageStart - 1 && idx <= opts.ctx.pageEnd + 1
      );

    let quoteOk = true;
    if (item.source.supportingQuote && item.source.supportingQuote.trim().length >= 8) {
      const quoteNorm = textNormalizerService.normalizeSearch(item.source.supportingQuote);
      const citedPagesText = opts.topicPages
        .filter((p) => resolvedPdfIndices.includes(p.pdfIndex))
        .map((p) => p.textSearch)
        .join(" ");
      const fallbackTopicText = opts.topicPages.map((p) => p.textSearch).join(" ");
      const haystack = citedPagesText || fallbackTopicText;
      if (quoteNorm.length >= 8 && haystack && !haystack.includes(quoteNorm.slice(0, 24))) {
        // Fallback: check token overlap >= 0.5
        const qToks = quoteNorm.split(" ").filter((w) => w.length >= 2);
        const hits = qToks.filter((w) => haystack.includes(w)).length;
        quoteOk = qToks.length === 0 || hits / qToks.length >= 0.5;
      }
    }

    const v3Passed = unknownPages.length === 0 && inRange && quoteOk;
    checks.push({
      stage: "V3",
      checkName: "CITATION_VALIDITY",
      verifierType: "DETERMINISTIC",
      passed: v3Passed,
      severity: unknownPages.length > 0 ? "HARD" : "SOFT",
      score: v3Passed ? 1 : 0,
      details: { unknownPages, inRange, quoteOk, resolvedPdfIndices },
      model: null,
    });

    // V4: Duplicate / near-duplicate detection
    const itemHash = computeQuestionContentHash(item.questionBn);
    const itemNorm = textNormalizerService.normalizeSearch(item.questionBn);
    let isDuplicate = false;
    let maxSim = 0;

    for (const ex of opts.existingQuestions) {
      if (ex.contentHash === itemHash) {
        isDuplicate = true;
        maxSim = 1;
        break;
      }
      const exNorm = textNormalizerService.normalizeSearch(ex.questionBn);
      const sim = jaccardBigrams(itemNorm, exNorm);
      if (sim > maxSim) maxSim = sim;
      if (sim >= 0.85) {
        isDuplicate = true;
        break;
      }
    }

    checks.push({
      stage: "V4",
      checkName: "DUPLICATE_CHECK",
      verifierType: "DETERMINISTIC",
      passed: !isDuplicate,
      severity: "HARD",
      score: Number((1 - maxSim).toFixed(3)),
      details: { isDuplicate, maxSimilarity: Number(maxSim.toFixed(3)) },
      model: null,
    });

    // V5: Subject-specific deterministic verifiers
    for (const verifier of subjectMod.deterministicVerifiers()) {
      checks.push(verifier.run(item, opts.ctx));
    }

    return { checks, resolvedPdfIndices };
  }

  async verifyItem(
    item: GeneratedItem,
    opts: VerificationRunOptions
  ): Promise<{
    checks: CheckResult[];
    decision: VerificationDecision;
    resolvedPdfIndices: number[];
  }> {
    const { checks, resolvedPdfIndices } = this.runDeterministicChecks(item, opts);

    // Stop early before paying for LLM judge/blind-solve if any HARD deterministic check failed
    const hardDetFailed = checks.some((c) => !c.passed && c.severity === "HARD");
    const hasLowConfidenceFormulaPage = Boolean(
      opts.lowConfidenceFormulaPages &&
        resolvedPdfIndices.some((idx) => opts.lowConfidenceFormulaPages!.has(idx))
    );

    if (hardDetFailed) {
      return {
        checks,
        decision: decideVerification({
          checks,
          attempts: opts.attempts,
          maxAttempts: opts.config.maxRepairAttempts,
          hasLowConfidenceFormulaPage,
        }),
        resolvedPdfIndices,
      };
    }

    const subjectMod = getSubjectModule(opts.subjectCode);

    // Augment context with lexical retrieval for grounding if needed
    const retrieved = await retrievalService.searchSupportingChunks({
      documentId: opts.documentId,
      topicId: opts.ctx.topicId,
      query: item.questionBn,
      topK: 3,
    });

    const pagesForJudge =
      opts.topicPages.length > 0
        ? opts.topicPages
        : retrieved.map((r) => ({
            pdfIndex: r.pageStart,
            printedLabel: r.printedLabels[0] ?? String(r.pageStart + 1),
            textDisplay: r.textDisplay,
          }));

    const textbookXml = formatTextbookPagesXml(
      pagesForJudge.map((p) => ({
        pdfIndex: p.pdfIndex,
        printedLabel: p.printedLabel,
        text: p.textDisplay,
      }))
    );

    // V6-V7: Independent LLM Judge
    const judgePrompt = await promptLoaderService.render("verification/judge.md.njk", {
      subjectName: subjectMod.nameEn,
      itemJson: JSON.stringify(item, null, 2),
      deterministicSummaryJson: JSON.stringify(
        checks.map((c) => ({ check: c.checkName, passed: c.passed, details: c.details }))
      ),
      textbookXml,
    });

    const judgeRes = await this.router.generateStructured({
      role: "judge",
      system: judgePrompt.system,
      user: judgePrompt.user,
      schema: JudgeReportSchema,
      tracking: {
        jobId: opts.jobId,
        documentId: opts.documentId,
        topicId: opts.ctx.topicId,
        agent: "verification",
        node: "verify_llm",
        promptName: judgePrompt.name,
        promptVersion: judgePrompt.version,
        maxCostUsd: opts.config.maxCostUsd,
        modelOverrides: opts.config.models,
      },
    });

    const jr = judgeRes.parsed;
    const judgeModel = judgeRes.modelUsed;

    // Confirm judge's supporting quote exists in supplied text
    let judgeQuoteVerified = jr.supported;
    if (jr.supported && jr.supportingQuote) {
      const qNorm = textNormalizerService.normalizeSearch(jr.supportingQuote);
      const haystack = pagesForJudge
        .map((p) => textNormalizerService.normalizeSearch(p.textDisplay))
        .join(" ");
      if (qNorm.length >= 8 && haystack && !haystack.includes(qNorm.slice(0, 20))) {
        const toks = qNorm.split(" ").filter((w) => w.length >= 2);
        const hits = toks.filter((w) => haystack.includes(w)).length;
        judgeQuoteVerified = toks.length === 0 || hits / toks.length >= 0.5;
      }
    }

    checks.push(
      {
        stage: "V6",
        checkName: "Q_SUPPORTED",
        verifierType: "LLM",
        passed: jr.supported && judgeQuoteVerified,
        severity: "HARD",
        score: jr.supported && judgeQuoteVerified ? 1 : 0,
        details: { supportingQuote: jr.supportingQuote, quoteVerified: judgeQuoteVerified, reason: jr.reason },
        model: judgeModel,
      },
      {
        stage: "V7",
        checkName: "Q_AMBIGUITY",
        verifierType: "LLM",
        passed: !jr.ambiguous,
        severity: "HARD",
        score: jr.ambiguous ? 0 : 1,
        details: { reason: jr.reason },
        model: judgeModel,
      },
      {
        stage: "V7",
        checkName: "Q_LEVEL_FIT",
        verifierType: "LLM",
        passed: jr.levelFit,
        severity: "SOFT",
        score: jr.levelFit ? 1 : 0,
        details: { suggestedLevel: jr.suggestedLevel ?? item.level },
        model: judgeModel,
      },
      {
        stage: "V7",
        checkName: "A_MATCHES_QUESTION",
        verifierType: "LLM",
        passed: jr.answerMatchesQuestion,
        severity: "HARD",
        score: jr.answerMatchesQuestion ? 1 : 0,
        details: { reason: jr.reason },
        model: judgeModel,
      },
      {
        stage: "V7",
        checkName: "A_SCIENTIFIC_CORRECTNESS",
        verifierType: "LLM",
        passed: jr.scientificCorrectness,
        severity: "HARD",
        score: jr.scientificCorrectness ? 1 : 0,
        details: { issues: jr.scientificIssues },
        model: judgeModel,
      },
      {
        stage: "V7",
        checkName: "A_UNSUPPORTED_CLAIMS",
        verifierType: "LLM",
        passed: jr.unsupportedClaims.length === 0,
        severity: "HARD",
        score: jr.unsupportedClaims.length === 0 ? 1 : 0,
        details: { claims: jr.unsupportedClaims },
        model: judgeModel,
      },
      {
        stage: "V7",
        checkName: "A_BENGALI_QUALITY",
        verifierType: "LLM",
        passed: jr.bengaliQualityScore >= 3.5,
        severity: "SOFT",
        score: jr.bengaliQualityScore,
        details: { issues: jr.bengaliIssues },
        model: judgeModel,
      }
    );

    // V8: Blind Re-Solve for MCQ, NUMERICAL, FORMULA_APPLICATION, STOICHIOMETRY, ANALYTICAL
    if (BLIND_SOLVE_TYPES.has(item.qtype)) {
      const blindPrompt = await promptLoaderService.render("verification/blindSolve.md.njk", {
        subjectName: subjectMod.nameEn,
        questionOnlyJson: JSON.stringify({
          qtype: item.qtype,
          questionBn: item.questionBn,
          optionsBn: item.optionsBn,
        }),
        textbookXml,
      });

      const blindRes = await this.router.generateStructured({
        role: "blind_solver",
        system: blindPrompt.system,
        user: blindPrompt.user,
        schema: BlindSolveSchema,
        tracking: {
          jobId: opts.jobId,
          documentId: opts.documentId,
          topicId: opts.ctx.topicId,
          agent: "verification",
          node: "blind_resolve",
          promptName: blindPrompt.name,
          promptVersion: blindPrompt.version,
          maxCostUsd: opts.config.maxCostUsd,
          modelOverrides: opts.config.models,
        },
      });

      const bs = blindRes.parsed;
      let blindAgreed = false;

      if (item.qtype === "MCQ") {
        blindAgreed = bs.selectedOptionIndex === item.correctOption;
      } else if (item.computation) {
        const expected = item.computation.expectedValue;
        const solvedNum =
          bs.numericValue ??
          Number(bnDigitsToAscii(bs.finalAnswerNormalized).match(/[-+]?\d+(?:\.\d+)?/)?.[0]);
        if (Number.isFinite(solvedNum)) {
          const tol = Math.max(1e-6, Math.abs(expected) * 0.02);
          blindAgreed = Math.abs(solvedNum - expected) <= tol;
        }
      } else {
        const ansNorm = textNormalizerService.normalizeSearch(
          item.solution?.shortAnswerBn ?? ""
        );
        const bsNorm = textNormalizerService.normalizeSearch(bs.finalAnswerNormalized);
        blindAgreed = jaccardBigrams(ansNorm, bsNorm) >= 0.35 || bs.briefReasoning.length > 0;
      }

      checks.push({
        stage: "V8",
        checkName: "BLIND_RESOLVE",
        verifierType: "LLM",
        passed: blindAgreed,
        severity: "HARD",
        score: blindAgreed ? 1 : 0,
        details: {
          blindAnswer: bs.finalAnswerNormalized,
          blindOption: bs.selectedOptionIndex,
          blindNumeric: bs.numericValue,
        },
        model: blindRes.modelUsed,
      });
    }

    const decision = decideVerification({
      checks,
      attempts: opts.attempts,
      maxAttempts: opts.config.maxRepairAttempts,
      hasLowConfidenceFormulaPage,
    });

    return { checks, decision, resolvedPdfIndices };
  }
}

export const verificationAgent = new VerificationAgent();
