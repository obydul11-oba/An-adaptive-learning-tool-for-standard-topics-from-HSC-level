import { isDbReady } from "../config/db.js";
import { IContentChunk } from "../models/contentChunk.model.js";
import { chunkRepository } from "../repositories/chunk.repository.js";
import { jaccardBigrams } from "./pageQuality.service.js";
import { textNormalizerService } from "./textNormalizer.service.js";

export interface RetrievedChunk {
  chunkId: string;
  topicId: string;
  chunkType: string;
  pageStart: number;
  pageEnd: number;
  printedLabels: string[];
  textDisplay: string;
  score: number;
}

function tokenOverlapScore(queryNorm: string, docNorm: string): number {
  const qTokens = new Set(queryNorm.split(" ").filter((t) => t.length >= 2));
  if (qTokens.size === 0) return 0;
  const dTokens = new Set(docNorm.split(" ").filter((t) => t.length >= 2));

  let hits = 0;
  for (const qt of qTokens) {
    if (dTokens.has(qt)) {
      hits++;
      continue;
    }
    // Handle Bengali inflectional suffix overlap (prefix match for >= 4 chars)
    if (qt.length >= 4) {
      for (const dt of dTokens) {
        if (dt.startsWith(qt.slice(0, 4)) || qt.startsWith(dt.slice(0, 4))) {
          hits += 0.6;
          break;
        }
      }
    }
  }
  return Math.min(1, hits / qTokens.size);
}

export class RetrievalService {
  /**
   * Lexical + character-trigram/bigram retrieval scoped strictly to documentId (and optional topicId).
   * Used for verification grounding in MVP (PDF §13.1 & §13.3).
   */
  async searchSupportingChunks(params: {
    documentId: string;
    topicId?: string;
    query: string;
    topK?: number;
  }): Promise<RetrievedChunk[]> {
    if (!isDbReady()) return [];
    const queryNorm = textNormalizerService.normalizeSearch(params.query);
    if (!queryNorm) return [];

    const topK = params.topK ?? 5;

    // 1. Try MongoDB $text candidates first, plus scoped topic/document fallback for Bengali inflections
    let candidates: Array<IContentChunk & { score?: number }> = [];
    try {
      candidates = await chunkRepository.textSearchScoped(params.documentId, queryNorm, {
        topicId: params.topicId,
        limit: 25,
      });
    } catch {
      candidates = [];
    }

    if (candidates.length < topK) {
      const scopedAll = await chunkRepository.findByDocumentScope(
        params.documentId,
        params.topicId
      );
      const seenIds = new Set(candidates.map((c) => String(c._id)));
      for (const chunk of scopedAll) {
        if (!seenIds.has(String(chunk._id))) {
          candidates.push(chunk);
        }
      }
    }

    const scored: RetrievedChunk[] = candidates.map((chunk) => {
      const tokenScore = tokenOverlapScore(queryNorm, chunk.textSearch);
      const bigramScore = jaccardBigrams(queryNorm, chunk.textSearch);
      const textBonus = chunk.score ? Math.min(0.25, chunk.score * 0.05) : 0;
      const combined = Number((0.65 * tokenScore + 0.35 * bigramScore + textBonus).toFixed(4));

      return {
        chunkId: String(chunk._id),
        topicId: String(chunk.topicId),
        chunkType: chunk.chunkType,
        pageStart: chunk.pageStart,
        pageEnd: chunk.pageEnd,
        printedLabels: chunk.printedLabels,
        textDisplay: chunk.textDisplay,
        score: combined,
      };
    });

    return scored
      .filter((r) => r.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}

export const retrievalService = new RetrievalService();
