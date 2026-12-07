import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface ChemistryConfig {
  atomicMasses: Record<string, number>;
  constants: Record<string, { value: number; unit: string }>;
}

export function loadChemistryConfig(): ChemistryConfig {
  const candidates = [
    path.join(__dirname, "atomicMasses.json"),
    path.resolve(process.cwd(), "src/subjects/chemistry/atomicMasses.json"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, "utf8")) as ChemistryConfig;
    }
  }
  throw new Error("Chemistry atomicMasses.json not found");
}

const CHEM_CONFIG = loadChemistryConfig();
export const ATOMIC_MASSES = CHEM_CONFIG.atomicMasses;

export interface ParsedFormula {
  atoms: Record<string, number>;
  charge: number;
}

function parseSingleSegment(segment: string): Record<string, number> {
  const stack: Array<Record<string, number>> = [{}];
  const openBrackets: string[] = [];
  let i = 0;

  while (i < segment.length) {
    const ch = segment[i]!;
    if (ch === "(" || ch === "[") {
      stack.push({});
      openBrackets.push(ch === "(" ? ")" : "]");
      i++;
    } else if (ch === ")" || ch === "]") {
      const expected = openBrackets.pop();
      if (expected !== ch) {
        throw new Error(`Mismatched bracket '${ch}' in formula '${segment}'`);
      }
      i++;
      const numMatch = segment.slice(i).match(/^\d+/);
      const mult = numMatch ? Number(numMatch[0]) : 1;
      if (numMatch) i += numMatch[0].length;
      const top = stack.pop()!;
      const target = stack[stack.length - 1]!;
      for (const [el, count] of Object.entries(top)) {
        target[el] = (target[el] ?? 0) + count * mult;
      }
    } else {
      const elMatch = segment.slice(i).match(/^([A-Z][a-z]?)(\d*)/);
      if (!elMatch) {
        throw new Error(`Invalid chemical token at '${segment.slice(i)}' in '${segment}'`);
      }
      const el = elMatch[1]!;
      if (!Object.prototype.hasOwnProperty.call(ATOMIC_MASSES, el)) {
        throw new Error(`Unknown chemical element '${el}' in '${segment}'`);
      }
      const count = elMatch[2] ? Number(elMatch[2]) : 1;
      i += elMatch[0].length;
      const target = stack[stack.length - 1]!;
      target[el] = (target[el] ?? 0) + count;
    }
  }

  if (stack.length !== 1 || openBrackets.length !== 0) {
    throw new Error(`Unbalanced brackets in formula '${segment}'`);
  }

  return stack[0]!;
}

/**
 * Parses a chemical formula supporting parentheses, coordination brackets,
 * hydrates (e.g. CuSO4·5H2O, CuSO4.5H2O), state symbols (aq/s/l/g),
 * ionic charges (e.g. Fe^2+, SO4^2-, MnO4-, H+), and free electrons (e- / e^-).
 */
export function parseChemicalFormula(raw: string): ParsedFormula {
  let s = raw.trim().replace(/\s+/g, "");
  if (!s) throw new Error("Empty chemical formula");

  // Strip trailing state symbols like (aq), (s), (l), (g)
  s = s.replace(/\((?:aq|s|l|g)\)$/i, "");

  // Handle free electron
  if (s === "e-" || s === "e^-") {
    return { atoms: {}, charge: -1 };
  }

  // Extract trailing charge (either ^2+, ^-, +, -)
  let charge = 0;
  const caretCharge = s.match(/\^(\d*)([+-])$/);
  if (caretCharge) {
    const mag = caretCharge[1] ? Number(caretCharge[1]) : 1;
    charge = caretCharge[2] === "+" ? mag : -mag;
    s = s.slice(0, caretCharge.index);
  } else {
    const plainCharge = s.match(/([+-])$/);
    if (plainCharge) {
      charge = plainCharge[1] === "+" ? 1 : -1;
      s = s.slice(0, plainCharge.index);
    }
  }

  if (!s) throw new Error(`Missing formula body in '${raw}'`);

  // Split hydrate segments on middle dot or period
  const parts = s.split(/[·.]/);
  const totalAtoms: Record<string, number> = {};

  for (const part of parts) {
    if (!part) throw new Error(`Empty hydrate segment in '${raw}'`);
    const leadMatch = part.match(/^(\d+)(.+)$/);
    const coeff = leadMatch ? Number(leadMatch[1]) : 1;
    const body = leadMatch ? leadMatch[2]! : part;
    const segAtoms = parseSingleSegment(body);
    for (const [el, cnt] of Object.entries(segAtoms)) {
      totalAtoms[el] = (totalAtoms[el] ?? 0) + cnt * coeff;
    }
  }

  return { atoms: totalAtoms, charge };
}

export function computeMolarMass(formula: string): number {
  const parsed = parseChemicalFormula(formula);
  let total = 0;
  for (const [el, cnt] of Object.entries(parsed.atoms)) {
    const mass = ATOMIC_MASSES[el];
    if (mass === undefined) {
      throw new Error(`Missing atomic mass for '${el}'`);
    }
    total += mass * cnt;
  }
  return Number(total.toFixed(4));
}

// --- Exact BigInt Rational Arithmetic for Matrix Nullspace ---

interface Frac {
  n: bigint;
  d: bigint;
}

function bigGcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function bigLcm(a: bigint, b: bigint): bigint {
  return (a / bigGcd(a, b)) * b;
}

function frac(n: bigint, d = 1n): Frac {
  if (d === 0n) throw new Error("Division by zero in rational matrix");
  if (n === 0n) return { n: 0n, d: 1n };
  const sign = d < 0n ? -1n : 1n;
  const g = bigGcd(n, d);
  return { n: (n * sign) / g, d: (d * sign) / g };
}

function fSub(a: Frac, b: Frac): Frac {
  return frac(a.n * b.d - b.n * a.d, a.d * b.d);
}

function fMul(a: Frac, b: Frac): Frac {
  return frac(a.n * b.n, a.d * b.d);
}

function fDiv(a: Frac, b: Frac): Frac {
  return frac(a.n * b.d, a.d * b.n);
}

function fNeg(a: Frac): Frac {
  return { n: -a.n, d: a.d };
}

/**
 * Computes exact smallest-positive-integer stoichiometry coefficients for a chemical equation
 * using rational RREF nullspace (including charge conservation for ionic equations).
 * Returns null if the equation cannot be uniquely balanced with positive integers.
 */
export function balanceChemicalEquation(
  reactants: string[],
  products: string[]
): number[] | null {
  if (reactants.length === 0 || products.length === 0) return null;

  const species = [...reactants, ...products];
  const parsed = species.map(parseChemicalFormula);
  const elements = Array.from(
    new Set(parsed.flatMap((p) => Object.keys(p.atoms)))
  ).sort();

  const hasCharges = parsed.some((p) => p.charge !== 0);
  const numCols = species.length;

  const matrix: Frac[][] = elements.map((el) =>
    parsed.map((p, j) => {
      const sign = j < reactants.length ? 1 : -1;
      return frac(BigInt(sign * (p.atoms[el] ?? 0)));
    })
  );

  if (hasCharges) {
    matrix.push(
      parsed.map((p, j) => {
        const sign = j < reactants.length ? 1 : -1;
        return frac(BigInt(sign * p.charge));
      })
    );
  }

  const numRows = matrix.length;
  if (numRows === 0) return null;

  // Gauss-Jordan RREF
  let pivotRow = 0;
  const pivotCols: number[] = [];

  for (let col = 0; col < numCols && pivotRow < numRows; col++) {
    let sel = -1;
    for (let r = pivotRow; r < numRows; r++) {
      if (matrix[r]![col]!.n !== 0n) {
        sel = r;
        break;
      }
    }
    if (sel === -1) continue;

    if (sel !== pivotRow) {
      [matrix[pivotRow], matrix[sel]] = [matrix[sel]!, matrix[pivotRow]!];
    }

    const pivotVal = matrix[pivotRow]![col]!;
    for (let c = col; c < numCols; c++) {
      matrix[pivotRow]![c] = fDiv(matrix[pivotRow]![c]!, pivotVal);
    }

    for (let r = 0; r < numRows; r++) {
      if (r === pivotRow) continue;
      const factor = matrix[r]![col]!;
      if (factor.n === 0n) continue;
      for (let c = col; c < numCols; c++) {
        matrix[r]![c] = fSub(matrix[r]![c]!, fMul(factor, matrix[pivotRow]![c]!));
      }
    }

    pivotCols.push(col);
    pivotRow++;
  }

  const pivotSet = new Set(pivotCols);
  const freeCols: number[] = [];
  for (let c = 0; c < numCols; c++) {
    if (!pivotSet.has(c)) freeCols.push(c);
  }

  // Must have a 1-dimensional nullspace for a unique balancing
  if (freeCols.length !== 1) return null;
  const freeCol = freeCols[0]!;

  const vec: Frac[] = Array.from({ length: numCols }, () => frac(0n));
  vec[freeCol] = frac(1n);
  pivotCols.forEach((pCol, rIdx) => {
    vec[pCol] = fNeg(matrix[rIdx]![freeCol]!);
  });

  // Scale to smallest positive integers
  let lcm = 1n;
  for (const v of vec) {
    lcm = bigLcm(lcm, v.d);
  }

  let ints = vec.map((v) => v.n * (lcm / v.d));
  if (ints[0]! < 0n) {
    ints = ints.map((x) => -x);
  }

  let g = 0n;
  for (const x of ints) {
    g = g === 0n ? (x < 0n ? -x : x) : bigGcd(g, x);
  }
  if (g > 1n) {
    ints = ints.map((x) => x / g);
  }

  if (ints.some((x) => x <= 0n)) return null;
  return ints.map((x) => Number(x));
}
