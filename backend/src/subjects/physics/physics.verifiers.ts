import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  abs,
  add,
  cos,
  divide,
  isUnit,
  MathNode,
  multiply,
  parse,
  pow,
  sin,
  sqrt,
  subtract,
  tan,
  unaryMinus,
  unaryPlus,
  unit,
  Unit,
} from "mathjs";
import { Computation, GeneratedItem, SolutionDraft } from "../../schemas/question.schema.js";
import { CheckResult } from "../../schemas/verification.schema.js";
import { bnDigitsToAscii } from "../../services/textNormalizer.service.js";
import { SubjectVerifier, TopicVerificationContext } from "../base.contract.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface PhysicsConstantsConfig {
  constants: Record<string, { value: number; unit: string; description: string }>;
  unitAliases: Record<string, string>;
}

export function loadPhysicsConstants(): PhysicsConstantsConfig {
  const candidates = [
    path.join(__dirname, "constants.json"),
    path.resolve(process.cwd(), "src/subjects/physics/constants.json"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, "utf8")) as PhysicsConstantsConfig;
    }
  }
  throw new Error("Physics constants.json not found");
}

const PHYSICS_CONFIG = loadPhysicsConstants();

const ALLOWED_FUNCTIONS = new Set([
  "sqrt",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "log",
  "log10",
  "exp",
  "abs",
  "min",
  "max",
]);

const DIMENSIONLESS_MARKERS = new Set(["", "-", "1", "dimensionless", "unitless", "none"]);

export function normalizeUnitString(rawUnit: string): string {
  const trimmed = rawUnit.trim();
  if (PHYSICS_CONFIG.unitAliases[trimmed]) {
    return PHYSICS_CONFIG.unitAliases[trimmed]!;
  }
  // Normalize superscripts and middle dot
  return trimmed
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/⁻¹/g, "^-1")
    .replace(/⁻²/g, "^-2")
    .replace(/·/g, "*");
}

export type EvalValue = number | Unit;

/**
 * Safe whitelisted AST evaluator for physical quantities (numbers + mathjs Units).
 * Blocks arbitrary code, attribute access, unknown symbols, and oversized exponents.
 */
export function safeEvalMath(expr: string, env: Record<string, EvalValue>): EvalValue {
  if (expr.length > 250) {
    throw new Error("Expression exceeds maximum length (250)");
  }

  // Support Python-style ** exponentiation by converting to ^ before mathjs parse
  const normalizedExpr = expr.replace(/\*\*/g, "^");
  const root = parse(normalizedExpr);

  const evalNode = (node: MathNode): EvalValue => {
    switch (node.type) {
      case "ParenthesisNode": {
        const paren = node as MathNode & { content: MathNode };
        return evalNode(paren.content);
      }

      case "ConstantNode": {
        const c = node as MathNode & { value: unknown };
        const num = Number(c.value);
        if (typeof c.value === "boolean" || !Number.isFinite(num)) {
          throw new Error(`Disallowed constant: ${String(c.value)}`);
        }
        return num;
      }

      case "SymbolNode": {
        const s = node as MathNode & { name: string };
        if (Object.prototype.hasOwnProperty.call(env, s.name)) {
          return env[s.name]!;
        }
        if (s.name === "pi") return Math.PI;
        if (s.name === "e") return Math.E;
        throw new Error(`Unknown or disallowed symbol: ${s.name}`);
      }

      case "OperatorNode": {
        const op = node as MathNode & { op: string; fn: string; args: MathNode[] };
        if (op.args.length === 1) {
          const arg = evalNode(op.args[0]!);
          if (op.op === "-") return unaryMinus(arg) as EvalValue;
          if (op.op === "+") return unaryPlus(arg) as EvalValue;
          throw new Error(`Disallowed unary operator: ${op.op}`);
        }
        if (op.args.length === 2) {
          const left = evalNode(op.args[0]!);
          const right = evalNode(op.args[1]!);
          switch (op.op) {
            case "+":
              return add(left, right) as EvalValue;
            case "-":
              return subtract(left, right) as EvalValue;
            case "*":
              return multiply(left, right) as EvalValue;
            case "/":
              return divide(left, right) as EvalValue;
            case "^": {
              if (typeof right !== "number" || !Number.isFinite(right) || Math.abs(right) > 20) {
                throw new Error("Exponent must be a finite number with |exp| <= 20");
              }
              return pow(left, right) as EvalValue;
            }
            default:
              throw new Error(`Disallowed operator: ${op.op}`);
          }
        }
        throw new Error(`Unsupported operator arity for ${op.op}`);
      }

      case "FunctionNode": {
        const fnNode = node as MathNode & { fn: MathNode; args: MathNode[] };
        if (fnNode.fn.type !== "SymbolNode") {
          throw new Error("Disallowed function target");
        }
        const fnName = (fnNode.fn as MathNode & { name: string }).name;
        if (!ALLOWED_FUNCTIONS.has(fnName)) {
          throw new Error(`Disallowed function: ${fnName}`);
        }
        const args = fnNode.args.map(evalNode);
        if (args.length === 0) throw new Error(`Missing arguments for ${fnName}`);

        const first = args[0]!;
        switch (fnName) {
          case "sqrt":
            return (isUnit(first) ? sqrt(first) : Math.sqrt(first)) as EvalValue;
          case "abs":
            return (isUnit(first) ? abs(first) : Math.abs(first)) as EvalValue;
          case "sin":
            return isUnit(first) ? (sin(first) as number) : Math.sin(first);
          case "cos":
            return isUnit(first) ? (cos(first) as number) : Math.cos(first);
          case "tan":
            return isUnit(first) ? (tan(first) as number) : Math.tan(first);
          case "asin":
            return Math.asin(toDimensionlessNumber(first));
          case "acos":
            return Math.acos(toDimensionlessNumber(first));
          case "atan":
            return Math.atan(toDimensionlessNumber(first));
          case "log":
            return Math.log(toDimensionlessNumber(first));
          case "log10":
            return Math.log10(toDimensionlessNumber(first));
          case "exp":
            return Math.exp(toDimensionlessNumber(first));
          case "min":
            return Math.min(...args.map(toDimensionlessNumber));
          case "max":
            return Math.max(...args.map(toDimensionlessNumber));
          default:
            throw new Error(`Unsupported function: ${fnName}`);
        }
      }

      default:
        throw new Error(`Disallowed expression element: ${node.type}`);
    }
  };

  return evalNode(root);
}

function toDimensionlessNumber(val: EvalValue): number {
  if (typeof val === "number") return val;
  if (isUnit(val)) {
    const dimless = val.toNumeric(val.formatUnits() || "1") as number;
    if (val.dimensions.every((d) => d === 0)) {
      return dimless;
    }
    throw new Error(`Expected dimensionless value, got unit ${val.formatUnits()}`);
  }
  throw new Error("Invalid numeric value");
}

function makeQuantity(value: number, unitStr: string): EvalValue {
  const norm = normalizeUnitString(unitStr);
  if (DIMENSIONLESS_MARKERS.has(norm.toLowerCase())) {
    return value;
  }
  return unit(value, norm);
}

export function checkComputationBlock(
  comp: Computation,
  relTol = 0.01
): { passed: boolean; check: string; recomputedValue?: number; details: Record<string, unknown> } {
  const env: Record<string, EvalValue> = {};
  for (const v of comp.given) {
    try {
      env[v.symbol] = makeQuantity(v.value, v.unit);
    } catch (err) {
      return {
        passed: false,
        check: "UNIT_ERROR",
        details: { symbol: v.symbol, unit: v.unit, error: err instanceof Error ? err.message : String(err) },
      };
    }
  }

  let rawResult: EvalValue;
  try {
    rawResult = safeEvalMath(comp.expression, env);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isDim = /units do not match|dimension/i.test(msg);
    return {
      passed: false,
      check: isDim ? "DIMENSION_MISMATCH" : "EXPRESSION_ERROR",
      details: { expression: comp.expression, error: msg },
    };
  }

  const targetUnitNorm = normalizeUnitString(comp.targetUnit);
  const targetIsDimensionless = DIMENSIONLESS_MARKERS.has(targetUnitNorm.toLowerCase());

  let valueInTarget: number;
  try {
    if (isUnit(rawResult)) {
      if (targetIsDimensionless) {
        if (!rawResult.dimensions.every((d) => d === 0)) {
          return {
            passed: false,
            check: "DIMENSION_MISMATCH",
            details: {
              gotUnits: rawResult.formatUnits(),
              expectedUnit: comp.targetUnit,
            },
          };
        }
        valueInTarget = rawResult.toNumber();
      } else {
        valueInTarget = rawResult.toNumber(targetUnitNorm);
      }
    } else {
      if (!targetIsDimensionless) {
        // Check if target unit itself is dimensionless (e.g. 'rad' from atan/sin is ok if explicitly handled, otherwise mismatch)
        return {
          passed: false,
          check: "DIMENSION_MISMATCH",
          details: { gotUnits: "dimensionless", expectedUnit: comp.targetUnit },
        };
      }
      valueInTarget = rawResult;
    }
  } catch (err) {
    return {
      passed: false,
      check: "DIMENSION_MISMATCH",
      details: {
        expression: comp.expression,
        targetUnit: comp.targetUnit,
        error: err instanceof Error ? err.message : String(err),
      },
    };
  }

  if (!Number.isFinite(valueInTarget)) {
    return {
      passed: false,
      check: "EXPRESSION_ERROR",
      details: { error: "Result is not finite", recomputed: valueInTarget },
    };
  }

  const diff = Math.abs(valueInTarget - comp.expectedValue);
  const tol = Math.max(1e-9, Math.abs(comp.expectedValue) * relTol);
  const ok = diff <= tol;

  return {
    passed: ok,
    check: "NUMERIC_RECOMPUTE",
    recomputedValue: Number(valueInTarget.toPrecision(8)),
    details: {
      recomputed: valueInTarget,
      claimed: comp.expectedValue,
      targetUnit: comp.targetUnit,
      relTol,
    },
  };
}

function extractNumbersFromProse(text: string): number[] {
  const ascii = bnDigitsToAscii(text);
  const matches = ascii.match(/[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/g) ?? [];
  return matches.map(Number).filter((n) => Number.isFinite(n));
}

function collectComputationPairs(item: GeneratedItem): Array<{
  label: string;
  comp: Computation;
  solution: SolutionDraft | null;
}> {
  const pairs: Array<{ label: string; comp: Computation; solution: SolutionDraft | null }> = [];
  if (item.computation) {
    pairs.push({ label: "main", comp: item.computation, solution: item.solution ?? null });
  }
  if (item.cqParts) {
    for (const part of item.cqParts) {
      if (part.computation) {
        pairs.push({ label: `part_${part.label}`, comp: part.computation, solution: part.solution });
      }
    }
  }
  return pairs;
}

export const physicsNumericVerifier: SubjectVerifier = {
  name: "NUMERIC_RECOMPUTE",
  severity: "HARD",
  run(item: GeneratedItem): CheckResult {
    const pairs = collectComputationPairs(item);
    if (pairs.length === 0) {
      return {
        stage: "V5",
        checkName: "NUMERIC_RECOMPUTE",
        verifierType: "DETERMINISTIC",
        passed: true,
        severity: "HARD",
        score: null,
        details: { skipped: true },
        model: null,
      };
    }

    const perPart: Record<string, unknown> = {};
    for (const { label, comp } of pairs) {
      const res = checkComputationBlock(comp);
      perPart[label] = res;
      if (!res.passed) {
        return {
          stage: "V5",
          checkName: res.check,
          verifierType: "DETERMINISTIC",
          passed: false,
          severity: "HARD",
          score: null,
          details: { part: label, ...res.details },
          model: null,
        };
      }
    }

    return {
      stage: "V5",
      checkName: "NUMERIC_RECOMPUTE",
      verifierType: "DETERMINISTIC",
      passed: true,
      severity: "HARD",
      score: 1,
      details: perPart,
      model: null,
    };
  },
};

export const physicsProseMatchVerifier: SubjectVerifier = {
  name: "PROSE_MATCHES_COMPUTATION",
  severity: "HARD",
  run(item: GeneratedItem): CheckResult {
    const pairs = collectComputationPairs(item);
    if (pairs.length === 0) {
      return {
        stage: "V5",
        checkName: "PROSE_MATCHES_COMPUTATION",
        verifierType: "DETERMINISTIC",
        passed: true,
        severity: "HARD",
        score: null,
        details: { skipped: true },
        model: null,
      };
    }

    for (const { label, comp, solution } of pairs) {
      if (!solution) continue;
      const recompute = checkComputationBlock(comp);
      if (!recompute.passed || recompute.recomputedValue === undefined) {
        continue; // NUMERIC_RECOMPUTE already catches this
      }
      const proseText = `${solution.finalAnswer ?? ""} ${solution.shortAnswerBn}`;
      const nums = extractNumbersFromProse(proseText);
      const target = recompute.recomputedValue;
      const tol = Math.max(1e-6, Math.abs(target) * 0.02);
      const matched = nums.some((n) => Math.abs(n - target) <= tol);

      if (!matched) {
        return {
          stage: "V5",
          checkName: "PROSE_MATCHES_COMPUTATION",
          verifierType: "DETERMINISTIC",
          passed: false,
          severity: "HARD",
          score: 0,
          details: { part: label, expectedNumber: target, proseNumbers: nums },
          model: null,
        };
      }
    }

    return {
      stage: "V5",
      checkName: "PROSE_MATCHES_COMPUTATION",
      verifierType: "DETERMINISTIC",
      passed: true,
      severity: "HARD",
      score: 1,
      details: {},
      model: null,
    };
  },
};

export const physicsConstantsVerifier: SubjectVerifier = {
  name: "CONSTANTS_CONSISTENCY",
  severity: "SOFT",
  run(item: GeneratedItem): CheckResult {
    const pairs = collectComputationPairs(item);
    const mismatches: Array<Record<string, unknown>> = [];

    for (const { label, comp } of pairs) {
      for (const v of comp.given) {
        const std = PHYSICS_CONFIG.constants[v.symbol];
        if (!std) continue;
        const unitNorm = normalizeUnitString(v.unit);
        if (unitNorm === std.unit) {
          const relDiff = Math.abs(v.value - std.value) / Math.max(1e-12, Math.abs(std.value));
          if (relDiff > 0.015) {
            mismatches.push({
              part: label,
              symbol: v.symbol,
              used: v.value,
              expectedNctb: std.value,
            });
          }
        }
      }
    }

    return {
      stage: "V5",
      checkName: "CONSTANTS_CONSISTENCY",
      verifierType: "DETERMINISTIC",
      passed: mismatches.length === 0,
      severity: "SOFT",
      score: mismatches.length === 0 ? 1 : 0,
      details: { mismatches },
      model: null,
    };
  },
};

export const physicsPlausibilityVerifier: SubjectVerifier = {
  name: "PLAUSIBLE_RANGE",
  severity: "HARD",
  run(item: GeneratedItem, _ctx: TopicVerificationContext): CheckResult {
    const pairs = collectComputationPairs(item);
    for (const { label, comp } of pairs) {
      const unit = normalizeUnitString(comp.targetUnit);
      const val = comp.expectedValue;
      // Speed of light ceiling for velocities unless photon/light mentioned
      if (unit === "m/s" && Math.abs(val) > 3.0001e8) {
        return {
          stage: "V5",
          checkName: "PLAUSIBLE_RANGE",
          verifierType: "DETERMINISTIC",
          passed: false,
          severity: "HARD",
          score: 0,
          details: { part: label, reason: "Speed exceeds speed of light c", val },
          model: null,
        };
      }
      // Absolute Kelvin temperature cannot be negative
      if (unit === "K" && val < 0) {
        return {
          stage: "V5",
          checkName: "PLAUSIBLE_RANGE",
          verifierType: "DETERMINISTIC",
          passed: false,
          severity: "HARD",
          score: 0,
          details: { part: label, reason: "Negative Kelvin temperature", val },
          model: null,
        };
      }
      // Efficiency percentage sanity
      if ((comp.targetSymbol === "eta" || comp.targetSymbol === "efficiency") && unit === "%" && (val < 0 || val > 100)) {
        return {
          stage: "V5",
          checkName: "PLAUSIBLE_RANGE",
          verifierType: "DETERMINISTIC",
          passed: false,
          severity: "HARD",
          score: 0,
          details: { part: label, reason: "Efficiency outside 0..100%", val },
          model: null,
        };
      }
    }

    return {
      stage: "V5",
      checkName: "PLAUSIBLE_RANGE",
      verifierType: "DETERMINISTIC",
      passed: true,
      severity: "HARD",
      score: 1,
      details: {},
      model: null,
    };
  },
};
