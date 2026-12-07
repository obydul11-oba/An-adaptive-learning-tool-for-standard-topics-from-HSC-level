import { KnowledgeCandidate, KnowledgeExtractor } from "../base.contract.js";

const REACTION_LINE_RE =
  /^([A-Za-z0-9()[\]·.+\-^\s]{2,50}\s*(?:->|→|⇌|<->)\s*[A-Za-z0-9()[\]·.+\-^\s]{2,50})$/;

export const chemistryReactionExtractor: KnowledgeExtractor = {
  itemType: "REACTION",
  extract(pageText: string, printedPage: string): KnowledgeCandidate[] {
    const candidates: KnowledgeCandidate[] = [];
    const seen = new Set<string>();

    for (const rawLine of pageText.split(/\r?\n/)) {
      const line = rawLine.trim();
      const match = line.match(REACTION_LINE_RE);
      if (match?.[1]) {
        const rxn = match[1].trim();
        if (!seen.has(rxn)) {
          seen.add(rxn);
          candidates.push({
            itemType: "REACTION",
            titleBn: `বিক্রিয়া: ${rxn}`,
            contentBn: line,
            latex: `\\ce{${rxn.replace(/→/g, "->").replace(/⇌/g, "<=>")}}`,
            printedPage,
          });
        }
      }
    }

    return candidates;
  },
};
