import { describe, expect, it } from "vitest";
import { GeneratedItem, GeneratedItemSchema } from "../../src/schemas/question.schema.js";
import { TopicVerificationContext } from "../../src/subjects/base.contract.js";
import {
  balanceChemicalEquation,
  computeMolarMass,
  parseChemicalFormula,
} from "../../src/subjects/chemistry/chemistry.balancer.js";
import {
  chemistryEquationBalanceVerifier,
  chemistryFormulaValidityVerifier,
} from "../../src/subjects/chemistry/chemistry.verifiers.js";
import {
  checkComputationBlock,
  physicsConstantsVerifier,
  physicsNumericVerifier,
  physicsPlausibilityVerifier,
  physicsProseMatchVerifier,
  safeEvalMath,
} from "../../src/subjects/physics/physics.verifiers.js";
import { getSubjectModule } from "../../src/subjects/registry.js";

const dummyCtx: TopicVerificationContext = {
  documentId: "doc1",
  topicId: "top1",
  topicTitleBn: "গতি",
  pageStart: 0,
  pageEnd: 2,
  usablePdfIndices: new Set([0, 1, 2]),
  formulaRiskPages: new Set(),
  topicPages: [],
  knowledgeItems: [],
  constants: {},
};

describe("Phase 5: Physics & Chemistry Modules and Deterministic Verifiers", () => {
  it("blocks malicious or disallowed AST expressions in safeEvalMath", () => {
    expect(() => safeEvalMath("process.exit(1)", {})).toThrow();
    expect(() => safeEvalMath("__import__('os')", {})).toThrow();
    expect(() => safeEvalMath("x = 5", { x: 1 })).toThrow();
    expect(() => safeEvalMath("2^50", {})).toThrow();
    expect(() => safeEvalMath("unknownVar + 1", {})).toThrow();
  });

  it("recomputes Physics formulas with units, trig, sqrt, and catches dimension mismatches", () => {
    // Kinematics: v = sqrt(u^2 + 2*a*s) -> sqrt(0 + 2 * 9.8 * 20) = 19.798989 m/s
    const kinCheck = checkComputationBlock({
      given: [
        { symbol: "u", value: 0, unit: "m/s", labelBn: "আদিবেগ" },
        { symbol: "a", value: 9.8, unit: "m/s^2", labelBn: "ত্বরণ" },
        { symbol: "s", value: 20, unit: "m", labelBn: "সরণ" },
      ],
      targetSymbol: "v",
      targetUnit: "m/s",
      expression: "sqrt(u**2 + 2*a*s)",
      expectedValue: 19.8,
      significantFigures: 3,
    });
    expect(kinCheck.passed).toBe(true);

    // Projectile horizontal velocity: v0 * cos(theta)
    const projCheck = checkComputationBlock({
      given: [
        { symbol: "v0", value: 20, unit: "m/s", labelBn: "বেগ" },
        { symbol: "theta", value: 60, unit: "deg", labelBn: "কোণ" },
      ],
      targetSymbol: "vx",
      targetUnit: "m/s",
      expression: "v0 * cos(theta)",
      expectedValue: 10,
      significantFigures: null,
    });
    expect(projCheck.passed).toBe(true);

    // Dimension mismatch: adding mass and distance
    const badDim = checkComputationBlock({
      given: [
        { symbol: "m", value: 5, unit: "kg", labelBn: "ভর" },
        { symbol: "d", value: 2, unit: "m", labelBn: "দূরত্ব" },
      ],
      targetSymbol: "x",
      targetUnit: "N",
      expression: "m + d",
      expectedValue: 7,
      significantFigures: null,
    });
    expect(badDim.passed).toBe(false);
    expect(badDim.check).toBe("DIMENSION_MISMATCH");
  });

  it("verifies Physics prose numbers (Bengali digits), NCTB constants, and plausibility", () => {
    const item: GeneratedItem = GeneratedItemSchema.parse({
      qtype: "NUMERICAL",
      level: 2,
      questionBn: "৫ kg ভরের বস্তুর ওপর ৯.৮ m/s² ত্বরণ সৃষ্টি করতে কত বল লাগবে?",
      solution: {
        shortAnswerBn: "প্রয়োজনীয় বল ৪৯ N।",
        finalAnswer: "৪৯ N",
        steps: [
          { titleBn: "প্রদত্ত", bodyBn: "m = ৫ kg, g = ৯.৮ m/s²", latex: null },
          { titleBn: "সূত্র", bodyBn: "F = m g", latex: "F = m g" },
        ],
        formulasUsed: ["F = m g"],
        textbookReference: { printedPages: ["১২"], pdfIndices: [0], supportingQuote: null },
      },
      computation: {
        given: [
          { symbol: "m", value: 5, unit: "kg", labelBn: "ভর" },
          { symbol: "g", value: 9.8, unit: "m/s^2", labelBn: "অভিকর্ষজ ত্বরণ" },
        ],
        targetSymbol: "F",
        targetUnit: "N",
        expression: "m * g",
        expectedValue: 49,
        significantFigures: 2,
      },
      source: { printedPages: ["১২"], pdfIndices: [0], supportingQuote: null },
    });

    expect(physicsNumericVerifier.run(item, dummyCtx).passed).toBe(true);
    expect(physicsProseMatchVerifier.run(item, dummyCtx).passed).toBe(true);
    expect(physicsConstantsVerifier.run(item, dummyCtx).passed).toBe(true);
    expect(physicsPlausibilityVerifier.run(item, dummyCtx).passed).toBe(true);

    // Wrong prose answer should fail PROSE_MATCHES_COMPUTATION
    const badProseItem: GeneratedItem = {
      ...item,
      solution: { ...item.solution!, shortAnswerBn: "৫০ N", finalAnswer: "৫০ N" },
    };
    expect(physicsProseMatchVerifier.run(badProseItem, dummyCtx).passed).toBe(false);

    // Non-NCTB g=10 should trigger SOFT constants warning
    const wrongConstantItem: GeneratedItem = {
      ...item,
      computation: {
        ...item.computation!,
        given: [
          { symbol: "m", value: 5, unit: "kg", labelBn: "ভর" },
          { symbol: "g", value: 10, unit: "m/s^2", labelBn: "অভিকর্ষজ ত্বরণ" },
        ],
        expectedValue: 50,
      },
    };
    const constCheck = physicsConstantsVerifier.run(wrongConstantItem, dummyCtx);
    expect(constCheck.passed).toBe(false);
    expect(constCheck.severity).toBe("SOFT");

    // Speed > c fails plausibility
    const fasterThanLight: GeneratedItem = {
      ...item,
      computation: {
        given: [{ symbol: "d", value: 1e9, unit: "m", labelBn: "দূরত্ব" }],
        targetSymbol: "v",
        targetUnit: "m/s",
        expression: "d / 1",
        expectedValue: 4e8,
        significantFigures: null,
      },
    };
    // Make denominator unit 1s so dimension passes numeric recompute; test plausibility directly
    expect(physicsPlausibilityVerifier.run(fasterThanLight, dummyCtx).passed).toBe(false);
  });

  it("parses complex chemical formulas (brackets, hydrates, charges) and computes NCTB molar mass", () => {
    const hydrate = parseChemicalFormula("CuSO4·5H2O");
    expect(hydrate.atoms).toEqual({ Cu: 1, S: 1, O: 9, H: 10 });
    expect(hydrate.charge).toBe(0);
    expect(computeMolarMass("CuSO4·5H2O")).toBe(249.5);

    const coord = parseChemicalFormula("K4[Fe(CN)6]");
    expect(coord.atoms).toEqual({ K: 4, Fe: 1, C: 6, N: 6 });

    const ion = parseChemicalFormula("SO4^2-(aq)");
    expect(ion.atoms).toEqual({ S: 1, O: 4 });
    expect(ion.charge).toBe(-2);

    expect(() => parseChemicalFormula("Xy2O3")).toThrow();
    expect(() => parseChemicalFormula("Ca(OH2")).toThrow();
  });

  it("balances molecular and ionic redox equations via exact rational nullspace", () => {
    expect(balanceChemicalEquation(["H2", "O2"], ["H2O"])).toEqual([2, 1, 2]);
    expect(balanceChemicalEquation(["Fe", "O2"], ["Fe2O3"])).toEqual([4, 3, 2]);
    expect(balanceChemicalEquation(["KMnO4", "HCl"], ["KCl", "MnCl2", "H2O", "Cl2"])).toEqual([
      2, 16, 2, 2, 8, 5,
    ]);

    // Ionic redox equation requiring charge conservation
    expect(
      balanceChemicalEquation(["MnO4-", "H+", "Fe^2+"], ["Mn^2+", "Fe^3+", "H2O"])
    ).toEqual([1, 8, 5, 1, 5, 4]);

    // Impossible/non-unique balancing
    expect(balanceChemicalEquation(["H2"], ["O2"])).toBeNull();
  });

  it("runs Chemistry deterministic verifiers and resolves both modules via registry", () => {
    const chem = getSubjectModule("chemistry");
    const phys = getSubjectModule("physics");
    expect(chem.deterministicVerifiers().length).toBeGreaterThanOrEqual(3);
    expect(phys.deterministicVerifiers().length).toBeGreaterThanOrEqual(4);

    const eqItem = GeneratedItemSchema.parse({
      qtype: "EQUATION_BALANCING",
      level: 2,
      questionBn: "Fe + O2 -> Fe2O3 সমীকরণটি সমতা কর।",
      solution: {
        shortAnswerBn: "4Fe + 3O2 -> 2Fe2O3",
        steps: [],
        textbookReference: { printedPages: ["৪৫"], pdfIndices: [0], supportingQuote: null },
      },
      equation: {
        reactants: ["Fe", "O2"],
        products: ["Fe2O3"],
        claimedCoefficients: [4, 3, 2],
      },
      source: { printedPages: ["৪৫"], pdfIndices: [0], supportingQuote: null },
    });

    expect(chemistryFormulaValidityVerifier.run(eqItem, dummyCtx).passed).toBe(true);
    expect(chemistryEquationBalanceVerifier.run(eqItem, dummyCtx).passed).toBe(true);

    const badEq: GeneratedItem = {
      ...eqItem,
      equation: { ...eqItem.equation!, claimedCoefficients: [2, 3, 2] },
    };
    expect(chemistryEquationBalanceVerifier.run(badEq, dummyCtx).passed).toBe(false);
  });
});
