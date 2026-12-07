import { Types } from "mongoose";
import { IDocumentPage } from "../models/documentPage.model.js";
import { IKnowledgeItem } from "../models/knowledgeItem.model.js";
import { ITopic } from "../models/topic.model.js";
import { chunkRepository, CreateContentChunkInput } from "../repositories/chunk.repository.js";
import { knowledgeRepository } from "../repositories/knowledge.repository.js";
import { topicRepository } from "../repositories/topic.repository.js";
import { ChunkType, KnowledgeType } from "../schemas/enums.js";
import { computeFormulaRisk } from "./pdfExtraction.service.js";
import { textNormalizerService } from "./textNormalizer.service.js";

/**
 * Estimates token count conservatively for Bengali + English scientific text.
 */
export function estimateTokens(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  // Bengali UTF-8 scripts consume more tokens per character than ASCII (~1 token per 2.2 chars)
  const bnChars = (clean.match(/[\u0980-\u09FF]/g) ?? []).length;
  const nonBnChars = clean.length - bnChars;
  return Math.max(1, Math.ceil(bnChars / 2.0 + nonBnChars / 4.0));
}

function mapKnowledgeToChunkType(itemType: KnowledgeType): ChunkType {
  switch (itemType) {
    case "DEFINITION":
    case "TERM":
      return "DEFINITION";
    case "LAW":
    case "PRINCIPLE":
      return "LAW";
    case "FORMULA":
      return "FORMULA";
    case "EXAMPLE":
      return "EXAMPLE";
    case "TABLE":
      return "TABLE";
    case "REACTION":
      return "REACTION";
    default:
      return "PARAGRAPH";
  }
}

interface RawChunkDraft {
  chunkType: ChunkType;
  pageStart: number;
  pageEnd: number;
  printedLabels: string[];
  textDisplay: string;
  tokenCount: number;
  containsFormula: boolean;
  atomic: boolean;
}

export class ChunkingService {
  private readonly minTokens = 80;
  private readonly maxTokens = 800;

  private splitLargeParagraph(text: string): string[] {
    if (estimateTokens(text) <= this.maxTokens) return [text];

    const sentences = text.split(/(?<=[।.?!])\s+/);
    const parts: string[] = [];
    let buf = "";

    for (const sent of sentences) {
      const candidate = buf ? `${buf} ${sent}` : sent;
      if (buf && estimateTokens(candidate) > this.maxTokens) {
        parts.push(buf);
        buf = sent;
      } else {
        buf = candidate;
      }
    }
    if (buf) parts.push(buf);
    return parts;
  }

  buildTopicChunks(params: {
    topic: ITopic;
    topicPages: IDocumentPage[];
    knowledgeItems: IKnowledgeItem[];
  }): RawChunkDraft[] {
    const drafts: RawChunkDraft[] = [];

    // 1. Atomic units from extracted knowledge items (never split inside formulas/laws/examples/tables/reactions)
    for (const ki of params.knowledgeItems) {
      const display = ki.latex
        ? `${ki.titleBn}: ${ki.contentBn}\n$$${ki.latex}$$`
        : `${ki.titleBn}: ${ki.contentBn}`;
      const pdfIndices = ki.sourcePages?.pdfIndices ?? [params.topic.pageStart];
      const printed = ki.sourcePages?.printedPages ?? [params.topic.printedStart];

      drafts.push({
        chunkType: mapKnowledgeToChunkType(ki.itemType),
        pageStart: Math.min(...pdfIndices),
        pageEnd: Math.max(...pdfIndices),
        printedLabels: printed,
        textDisplay: display.trim(),
        tokenCount: estimateTokens(display),
        containsFormula: Boolean(ki.latex) || ki.itemType === "FORMULA" || computeFormulaRisk(display),
        atomic: true,
      });
    }

    // 2. Paragraph blocks from the topic's pages
    for (const page of params.topicPages) {
      const paragraphs = page.textDisplay
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);

      for (const para of paragraphs) {
        const subBlocks = this.splitLargeParagraph(para);
        for (const block of subBlocks) {
          const label = page.printedLabel ?? String(page.pdfIndex + 1);
          drafts.push({
            chunkType: "PARAGRAPH",
            pageStart: page.pdfIndex,
            pageEnd: page.pdfIndex,
            printedLabels: [label],
            textDisplay: block,
            tokenCount: estimateTokens(block),
            containsFormula: computeFormulaRisk(block),
            atomic: false,
          });
        }
      }
    }

    // 3. Merge tiny chunks (< 80 tokens) with adjacent chunks inside the same topic (up to maxTokens)
    const merged: RawChunkDraft[] = [];
    for (const curr of drafts) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        !curr.atomic &&
        !prev.atomic &&
        (prev.tokenCount < this.minTokens || curr.tokenCount < this.minTokens) &&
        prev.tokenCount + curr.tokenCount <= this.maxTokens
      ) {
        prev.textDisplay = `${prev.textDisplay}\n\n${curr.textDisplay}`;
        prev.pageStart = Math.min(prev.pageStart, curr.pageStart);
        prev.pageEnd = Math.max(prev.pageEnd, curr.pageEnd);
        prev.printedLabels = Array.from(new Set([...prev.printedLabels, ...curr.printedLabels]));
        prev.tokenCount = estimateTokens(prev.textDisplay);
        prev.containsFormula = prev.containsFormula || curr.containsFormula;
      } else {
        merged.push({ ...curr });
      }
    }

    return merged;
  }

  async chunkAndPersistChapter(params: {
    documentId: string;
    chapterId: string;
    usablePages: IDocumentPage[];
  }): Promise<number> {
    const chObjId = new Types.ObjectId(params.chapterId);
    const docObjId = new Types.ObjectId(params.documentId);

    const topics = await topicRepository.findByChapterId(chObjId);
    const allKnowledge = await knowledgeRepository.findByChapterId(chObjId);

    // Leaf topics = topics not referenced as parentTopicId by any other topic
    const parentIds = new Set(
      topics.map((t) => (t.parentTopicId ? String(t.parentTopicId) : null)).filter(Boolean)
    );
    const leafTopics = topics.filter((t) => !parentIds.has(String(t._id)));
    const targetTopics = leafTopics.length > 0 ? leafTopics : topics;

    const allChunkInputs: CreateContentChunkInput[] = [];

    for (const topic of targetTopics) {
      const topicIdStr = String(topic._id);
      const topicPages = params.usablePages.filter(
        (p) => p.pdfIndex >= topic.pageStart && p.pdfIndex <= topic.pageEnd
      );
      const topicKnowledge = allKnowledge.filter((k) => String(k.topicId) === topicIdStr);

      const drafts = this.buildTopicChunks({
        topic,
        topicPages,
        knowledgeItems: topicKnowledge,
      });

      drafts.forEach((d, seq) => {
        allChunkInputs.push({
          documentId: docObjId,
          chapterId: chObjId,
          topicId: topic._id as Types.ObjectId,
          chunkType: d.chunkType,
          seq,
          pageStart: d.pageStart,
          pageEnd: d.pageEnd,
          printedLabels: d.printedLabels,
          textDisplay: d.textDisplay,
          textSearch: textNormalizerService.normalizeSearch(d.textDisplay),
          tokenCount: d.tokenCount,
          containsFormula: d.containsFormula,
        });
      });
    }

    await chunkRepository.replaceForChapter(chObjId, allChunkInputs);
    return allChunkInputs.length;
  }
}

export const chunkingService = new ChunkingService();
