import { KnowledgeCandidate, KnowledgeExtractor } from "../base.contract.js";

const EQUATION_LINE_RE =
  /^([A-Za-z][A-Za-z0-9_']*\s*=\s*[A-Za-z0-9_+\-*/^()\s√πΔθλμπωαβγ.]{2,60})(?:\s*\([০-৯0-9.]+\))?$/;

export const physicsFormulaExtractor: KnowledgeExtractor = {
  itemType: "FORMULA",
  extract(pageText: string, printedPage: string): KnowledgeCandidate[] {
    const candidates: KnowledgeCandidate[] = [];
    const seen = new Set<string>();

    for (const rawLine of pageText.split(/\r?\n/)) {
      const line = rawLine.trim();
      const match = line.match(EQUATION_LINE_RE);
      if (match?.[1]) {
        const latex = match[1].trim();
        if (!seen.has(latex)) {
          seen.add(latex);
          candidates.push({
            itemType: "FORMULA",
            titleBn: `সূত্র: ${latex}`,
            contentBn: line,
            latex,
            printedPage,
          });
        }
      }
    }
    return candidates;
  },
};
