import { GeneratedItem } from "../../schemas/question.schema.js";
import { CheckResult } from "../../schemas/verification.schema.js";
import { SubjectVerifier, TopicVerificationContext } from "../base.contract.js";
import {
  physicsNumericVerifier,
  physicsProseMatchVerifier,
} from "../physics/physics.verifiers.js";
import {
  balanceChemicalEquation,
  parseChemicalFormula,
} from "./chemistry.balancer.js";

export const chemistryFormulaValidityVerifier: SubjectVerifier = {
  name: "FORMULA_VALIDITY",
  severity: "HARD",
  run(item: GeneratedItem): CheckResult {
    if (!item.equation) {
      return {
        stage: "V5",
        checkName: "FORMULA_VALIDITY",
        verifierType: "DETERMINISTIC",
        passed: true,
        severity: "HARD",
        score: null,
        details: { skipped: true },
        model: null,
      };
    }

    const allSpecies = [...item.equation.reactants, ...item.equation.products];
    const invalid: Array<{ formula: string; error: string }> = [];

    for (const sp of allSpecies) {
      try {
        parseChemicalFormula(sp);
      } catch (err) {
        invalid.push({
          formula: sp,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      stage: "V5",
      checkName: "FORMULA_VALIDITY",
      verifierType: "DETERMINISTIC",
      passed: invalid.length === 0,
      severity: "HARD",
      score: invalid.length === 0 ? 1 : 0,
      details: { invalid },
      model: null,
    };
  },
};

export const chemistryEquationBalanceVerifier: SubjectVerifier = {
  name: "EQUATION_BALANCE",
  severity: "HARD",
  run(item: GeneratedItem): CheckResult {
    if (!item.equation) {
      return {
        stage: "V5",
        checkName: "EQUATION_BALANCE",
        verifierType: "DETERMINISTIC",
        passed: true,
        severity: "HARD",
        score: null,
        details: { skipped: true },
        model: null,
      };
    }

    const { reactants, products, claimedCoefficients } = item.equation;
    let expected: number[] | null = null;
    try {
      expected = balanceChemicalEquation(reactants, products);
    } catch (err) {
      return {
        stage: "V5",
        checkName: "EQUATION_BALANCE",
        verifierType: "DETERMINISTIC",
        passed: false,
        severity: "HARD",
        score: 0,
        details: { error: err instanceof Error ? err.message : String(err) },
        model: null,
      };
    }

    const passed =
      expected !== null &&
      expected.length === claimedCoefficients.length &&
      expected.every((v, i) => v === claimedCoefficients[i]);

    return {
      stage: "V5",
      checkName: "EQUATION_BALANCE",
      verifierType: "DETERMINISTIC",
      passed,
      severity: "HARD",
      score: passed ? 1 : 0,
      details: {
        expected,
        claimed: claimedCoefficients,
        reactants,
        products,
      },
      model: null,
    };
  },
};

export const chemistryKnownReactionVerifier: SubjectVerifier = {
  name: "REACTION_CONSISTENCY",
  severity: "SOFT",
  run(item: GeneratedItem, ctx: TopicVerificationContext): CheckResult {
    if (!item.equation) {
      return {
        stage: "V5",
        checkName: "REACTION_CONSISTENCY",
        verifierType: "DETERMINISTIC",
        passed: true,
        severity: "SOFT",
        score: null,
        details: { skipped: true },
        model: null,
      };
    }

    const knownReactions = ctx.knowledgeItems.filter((k) => k.itemType === "REACTION");
    if (knownReactions.length === 0) {
      return {
        stage: "V5",
        checkName: "REACTION_CONSISTENCY",
        verifierType: "DETERMINISTIC",
        passed: true,
        severity: "SOFT",
        score: null,
        details: { note: "No textbook reaction items extracted for topic; deferring to LLM judge" },
        model: null,
      };
    }

    const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
    const targetReactants = new Set(item.equation.reactants.map(norm));
    const targetProducts = new Set(item.equation.products.map(norm));

    const matched = knownReactions.some((kr) => {
      const payload = kr.payload as { reactants?: string[]; products?: string[] } | undefined;
      if (payload?.reactants && payload?.products) {
        const krR = new Set(payload.reactants.map(norm));
        const krP = new Set(payload.products.map(norm));
        return (
          targetReactants.size === krR.size &&
          targetProducts.size === krP.size &&
          Array.from(targetReactants).every((r) => krR.has(r)) &&
          Array.from(targetProducts).every((p) => krP.has(p))
        );
      }
      // Fallback: check formula strings appear in stored reaction content
      const contentNorm = norm(kr.contentBn + (kr.latex ?? ""));
      return (
        item.equation!.reactants.every((r) => contentNorm.includes(norm(r))) &&
        item.equation!.products.every((p) => contentNorm.includes(norm(p)))
      );
    });

    return {
      stage: "V5",
      checkName: "REACTION_CONSISTENCY",
      verifierType: "DETERMINISTIC",
      passed: matched,
      severity: "SOFT",
      score: matched ? 1 : 0,
      details: {
        matchedTextbookReaction: matched,
        knownCount: knownReactions.length,
      },
      model: null,
    };
  },
};

export const chemistryVerifiers: SubjectVerifier[] = [
  chemistryFormulaValidityVerifier,
  chemistryEquationBalanceVerifier,
  chemistryKnownReactionVerifier,
  physicsNumericVerifier,
  physicsProseMatchVerifier,
];
