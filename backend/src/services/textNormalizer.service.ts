import { IBilingualTerm } from "../models/documentPage.model.js";

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const ASCII_DIGITS = "0123456789";

const BN_TO_ASCII_MAP: Record<string, string> = {};
const ASCII_TO_BN_MAP: Record<string, string> = {};
for (let i = 0; i < 10; i++) {
  BN_TO_ASCII_MAP[BN_DIGITS[i]!] = ASCII_DIGITS[i]!;
  ASCII_TO_BN_MAP[ASCII_DIGITS[i]!] = BN_DIGITS[i]!;
}

// Protected scientific patterns shielded during regex cleaning
const PROTECTED_SPAN_REGEX =
  /(\$[^$]+\$|\\ce\{[^}]+\}|(?:[A-Z][a-z]?(?:\d+|[₀-₉]+)?|\([A-Za-z0-9]+\)\d*)(?:\s*(?:\+|->|→|⇌|<->)\s*(?:[A-Z][a-z]?(?:\d+|[₀-₉]+)?|\([A-Za-z0-9]+\)\d*))+(?:[⁰-⁹⁺⁻]+)?|\b\d+(?:\.\d+)?\s*(?:m\/s[²2]?|mol\/L|kg·m\/s[²2]?|km\/h|m\/s|kg|g\/mol|J\/kg|N·m|Pa|Hz|Ω|°C|K)\b)/g;

/**
 * Converts Bengali digits (০-৯) to ASCII digits (0-9).
 */
export function bnDigitsToAscii(text: string): string {
  return text.replace(/[০-৯]/g, (d) => BN_TO_ASCII_MAP[d] ?? d);
}

/**
 * Converts ASCII digits (0-9) to Bengali digits (০-৯).
 */
export function asciiDigitsToBn(text: string): string {
  return text.replace(/[0-9]/g, (d) => ASCII_TO_BN_MAP[d] ?? d);
}

/**
 * Repairs visual-order pre-base Bengali vowel signs (ি, ে, ৈ) emitted before a consonant
 * by some PDF text extractors into logical Unicode order (consonant + vowel sign).
 */
export function repairPreBaseVowels(text: string): string {
  // Match pre-base vowel sign at start of string or after non-Bengali-letter, followed by a Bengali consonant
  return text.replace(
    /(^|[^\u0980-\u09FF])([\u09BF\u09C7\u09C8])([\u0995-\u09B9\u09DC-\u09DF])/g,
    "$1$3$2"
  );
}

/**
 * Repairs common OCR confusion where vertical bar (|), pipe, or standalone I/l between
 * Bengali text is actually a Bengali Danda (।, U+0964).
 */
export function repairOcrDanda(text: string): string {
  // Replace '|' adjacent to Bengali letters with '।'
  let out = text.replace(/([\u0980-\u09FF])[ \t]*\|(?=\s|$)/g, "$1।");
  // Replace isolated 'I' or 'l' flanked by Bengali words and whitespace/end
  out = out.replace(/([\u0980-\u09FF])[ \t]+[Il](?=[ \t]+[\u0980-\u09FF]|[ \t]*$)/gm, "$1।");
  return out;
}

function protectScientificSpans(text: string): { masked: string; spans: string[] } {
  const spans: string[] = [];
  const masked = text.replace(PROTECTED_SPAN_REGEX, (match) => {
    const idx = spans.length;
    spans.push(match);
    return `__SCI_SPAN_${idx}__`;
  });
  return { masked, spans };
}

function restoreScientificSpans(text: string, spans: string[]): string {
  return text.replace(/__SCI_SPAN_(\d+)__/g, (_m, idxStr) => spans[Number(idxStr)] ?? "");
}

function normalizeQuotesAndDashes(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00A0/g, " ");
}

function isBoundaryLineEnd(line: string): boolean {
  return /[।॥.?!:]$/.test(line);
}

function isHeadingOrListStart(line: string): boolean {
  return /^(?:[০-৯0-9]+(?:\.[০-৯0-9]+)*[.)]|[ক-ঘ][.)]|[•\-*▪]|অধ্যায়|অনুশীলনী|উদাহরণ|গাণিতিক)/.test(
    line
  );
}

/**
 * Rejoins wrapped lines inside paragraphs while preserving sentence endings, headings, and lists.
 */
export function rejoinParagraphLines(text: string): string {
  const rawLines = text.split(/\r?\n/);
  const result: string[] = [];

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      if (result.length > 0 && result[result.length - 1] !== "") {
        result.push("");
      }
      continue;
    }

    if (result.length === 0 || result[result.length - 1] === "") {
      result.push(line);
      continue;
    }

    const prev = result[result.length - 1]!;
    if (isBoundaryLineEnd(prev) || isHeadingOrListStart(line) || isHeadingOrListStart(prev)) {
      result.push(line);
    } else if (/^[a-zA-Z0-9].*-$/.test(prev) && /^[a-zA-Z]/.test(line)) {
      // English hyphenated line break
      result[result.length - 1] = prev.slice(0, -1) + line;
    } else {
      result[result.length - 1] = `${prev} ${line}`;
    }
  }

  return result.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export class TextNormalizerService {
  /**
   * Produces faithful, minimally-changed Bengali text for student display and LLM prompts.
   * Keeps ZWJ/ZWNJ (\u200C/\u200D), preserves Bengali digits, and shields scientific spans.
   */
  normalizeDisplay(input: string, options: { fromOcr?: boolean; rejoinLines?: boolean } = {}): string {
    if (!input) return "";

    // 1. Unicode NFC + strip BOM, soft hyphens, and C0/C1 control chars (keep \n, \t, ZWJ, ZWNJ)
    let text = input.normalize("NFC");
    text = text.replace(/[\uFEFF\u00AD]/g, "");
    // eslint-disable-next-line no-control-regex
    text = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");

    // 2. Protect formulas/units/reactions before punctuation/OCR cleanup
    const { masked, spans } = protectScientificSpans(text);
    let cleaned = normalizeQuotesAndDashes(masked);

    // 3. Repair visual-order pre-base Bengali vowels if emitted by extractor
    cleaned = repairPreBaseVowels(cleaned);

    // 4. Repair OCR danda confusion if requested (or when '|' appears next to Bengali)
    if (options.fromOcr) {
      cleaned = repairOcrDanda(cleaned);
    } else {
      cleaned = cleaned.replace(/([\u0980-\u09FF])[ \t]*\|(?=\s|$)/g, "$1।");
    }

    // 5. Collapse repeated horizontal whitespace per line
    cleaned = cleaned
      .split(/\r?\n/)
      .map((line) => line.replace(/[ \t]+/g, " ").trim())
      .join("\n");

    if (options.rejoinLines !== false) {
      cleaned = rejoinParagraphLines(cleaned);
    }

    return restoreScientificSpans(cleaned, spans).trim();
  }

  /**
   * Produces aggressively normalized text for search indexing, duplicate detection, and citation overlap.
   * Strips ZWJ/ZWNJ, converts Bengali digits to ASCII, lowercases Latin, and strips punctuation.
   */
  normalizeSearch(input: string): string {
    if (!input) return "";
    let text = this.normalizeDisplay(input, { rejoinLines: false });
    text = bnDigitsToAscii(text);
    // Strip ZWJ and ZWNJ so conjunct variants match cleanly in search/dedupe
    text = text.replace(/[\u200C\u200D]/g, "");
    text = text.toLowerCase();
    // Strip punctuation/symbols while keeping Unicode letters, combining marks, digits, whitespace
    text = text.replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ");
    return text.replace(/\s+/g, " ").trim();
  }

  /**
   * Extracts bilingual "Bengali term (English term)" pairs common in NCTB science textbooks.
   */
  extractBilingualTerms(text: string): IBilingualTerm[] {
    const terms: IBilingualTerm[] = [];
    const seen = new Set<string>();
    const stopWords = new Set(["এবং", "ও", "বা", "অথবা", "যে", "এই", "একটি", "হলো", "হয়", "তাকে", "বলে"]);
    const regex = /((?:[\u0980-\u09FF-]+\s+){0,3}[\u0980-\u09FF-]+)\s*\(([A-Za-z][A-Za-z0-9\s-]{1,40})\)/g;

    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const enWords = match[2]!.trim().split(/\s+/).filter(Boolean);
      const rawBnWords = match[1]!.trim().split(/\s+/).filter(Boolean);
      // Take up to max(1, enWords.length) trailing Bengali words, stopping before conjunctions/verbs
      const selectedBn: string[] = [];
      for (let i = rawBnWords.length - 1; i >= 0 && selectedBn.length < Math.max(1, enWords.length); i--) {
        const w = rawBnWords[i]!;
        if (stopWords.has(w) || /(?:কে|ের|তে)$/.test(w)) {
          if (selectedBn.length > 0) break;
          continue;
        }
        selectedBn.unshift(w);
      }
      const termBn = (selectedBn.length > 0 ? selectedBn : rawBnWords.slice(-1)).join(" ");
      const termEn = enWords.join(" ");
      const key = `${termBn.toLowerCase()}::${termEn.toLowerCase()}`;
      if (!seen.has(key) && termBn.length >= 2 && termEn.length >= 2) {
        seen.add(key);
        terms.push({ termBn, termEn });
      }
    }
    return terms;
  }
}

export const textNormalizerService = new TextNormalizerService();
