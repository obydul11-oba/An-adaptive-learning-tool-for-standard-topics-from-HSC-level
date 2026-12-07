import { Types } from "mongoose";
import { withTransaction } from "../config/db.js";
import { IDocumentPage } from "../models/documentPage.model.js";
import { ITopic } from "../models/topic.model.js";
import { chapterRepository } from "../repositories/chapter.repository.js";
import { CreateKnowledgeItemInput, knowledgeRepository } from "../repositories/knowledge.repository.js";
import { topicRepository, UpsertDependencyInput } from "../repositories/topic.repository.js";
import {
  ChapterOutline,
  ChapterOutlineSchema,
  DependencyDraft,
  ReconciliationOutputSchema,
  SectionAnalysis,
  SectionAnalysisSchema,
  TopicOutlineItem,
} from "../schemas/chapter.schema.js";
import { RunConfig } from "../schemas/enums.js";
import {
  formatTextbookPagesXml,
  promptLoaderService,
} from "../services/llm/promptLoader.service.js";
import { modelRouter, ModelRouter } from "../services/llm/router.service.js";
import { bnDigitsToAscii } from "../services/textNormalizer.service.js";
import { getSubjectModule } from "../subjects/registry.js";

export interface PageLabelIndex {
  labelToPdfIndex: Map<string, number>;
  pdfIndexToLabel: Map<number, string>;
  usablePdfIndices: Set<number>;
}

export function buildPageLabelIndex(usablePages: IDocumentPage[]): PageLabelIndex {
  const labelToPdfIndex = new Map<string, number>();
  const pdfIndexToLabel = new Map<number, string>();
  const usablePdfIndices = new Set<number>();

  for (const p of usablePages) {
    usablePdfIndices.add(p.pdfIndex);
    const displayLabel = p.printedLabel ?? String(p.pdfIndex + 1);
    pdfIndexToLabel.set(p.pdfIndex, displayLabel);

    // Map both Bengali and ASCII forms + 1-based fallback
    labelToPdfIndex.set(displayLabel.trim(), p.pdfIndex);
    labelToPdfIndex.set(bnDigitsToAscii(displayLabel.trim()), p.pdfIndex);
    labelToPdfIndex.set(String(p.pdfIndex + 1), p.pdfIndex);
  }

  return { labelToPdfIndex, pdfIndexToLabel, usablePdfIndices };
}

export function resolvePrintedLabel(label: string, idx: PageLabelIndex): number | null {
  const trimmed = label.trim();
  const direct = idx.labelToPdfIndex.get(trimmed);
  if (direct !== undefined) return direct;
  const ascii = idx.labelToPdfIndex.get(bnDigitsToAscii(trimmed));
  return ascii !== undefined ? ascii : null;
}

export function validateChapterOutline(
  outline: ChapterOutline,
  usablePages: IDocumentPage[]
): { valid: boolean; problems: string[] } {
  const problems: string[] = [];
  const idx = buildPageLabelIndex(usablePages);

  const minTopics = usablePages.length >= 2 ? 2 : 1;
  if (outline.topics.length < minTopics) {
    problems.push(`Expected at least ${minTopics} topics, got ${outline.topics.length}`);
  }

  const seenKeys = new Set<string>();
  const coveredPdfIndices = new Set<number>();

  for (const t of outline.topics) {
    if (seenKeys.has(t.key)) {
      problems.push(`Duplicate topic key: ${t.key}`);
    }
    seenKeys.add(t.key);

    const startIdx = resolvePrintedLabel(t.printedStart, idx);
    const endIdx = resolvePrintedLabel(t.printedEnd, idx);

    if (startIdx === null) {
      problems.push(`Topic ${t.key} cites unknown printedStart '${t.printedStart}'`);
    }
    if (endIdx === null) {
      problems.push(`Topic ${t.key} cites unknown printedEnd '${t.printedEnd}'`);
    }
    if (startIdx !== null && endIdx !== null) {
      if (startIdx > endIdx) {
        problems.push(`Topic ${t.key} has printedStart (${t.printedStart}) after printedEnd (${t.printedEnd})`);
      } else {
        for (let p = startIdx; p <= endIdx; p++) {
          if (idx.usablePdfIndices.has(p)) {
            coveredPdfIndices.add(p);
          }
        }
      }
    }
  }

  const coverageRatio =
    idx.usablePdfIndices.size > 0 ? coveredPdfIndices.size / idx.usablePdfIndices.size : 0;
  if (coverageRatio < 0.9) {
    problems.push(
      `Topics cover only ${(coverageRatio * 100).toFixed(1)}% of usable pages (must be >= 90%)`
    );
  }

  return { valid: problems.length === 0, problems };
}

/**
 * Deterministically removes cycles from PREREQUISITE edges by dropping the weakest edge
 * (fewest evidencePages, then shortest rationale) in any detected cycle.
 */
export function removeDagCycles(edges: DependencyDraft[]): {
  acyclic: DependencyDraft[];
  dropped: DependencyDraft[];
} {
  const prereqs = edges.filter((e) => e.kind === "PREREQUISITE" && e.topicKey !== e.requiresKey);
  const related = edges.filter((e) => e.kind === "RELATED" && e.topicKey !== e.requiresKey);
  const kept = [...prereqs];
  const dropped: DependencyDraft[] = [];

  const findCycleEdgeIndices = (list: DependencyDraft[]): number[] | null => {
    const adj = new Map<string, Array<{ next: string; edgeIdx: number }>>();
    const nodes = new Set<string>();

    list.forEach((e, idx) => {
      nodes.add(e.topicKey);
      nodes.add(e.requiresKey);
      const arr = adj.get(e.topicKey) ?? [];
      arr.push({ next: e.requiresKey, edgeIdx: idx });
      adj.set(e.topicKey, arr);
    });

    const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
    const stackEdges: Array<{ node: string; edgeIdx: number }> = [];

    const dfs = (u: string): number[] | null => {
      state.set(u, 1);
      for (const { next, edgeIdx } of adj.get(u) ?? []) {
        const st = state.get(next) ?? 0;
        if (st === 1) {
          const cycleEdges = [edgeIdx];
          for (let i = stackEdges.length - 1; i >= 0; i--) {
            cycleEdges.push(stackEdges[i]!.edgeIdx);
            if (stackEdges[i]!.node === next) break;
          }
          return cycleEdges;
        }
        if (st === 0) {
          stackEdges.push({ node: next, edgeIdx });
          const found = dfs(next);
          stackEdges.pop();
          if (found) return found;
        }
      }
      state.set(u, 2);
      return null;
    };

    for (const node of nodes) {
      if ((state.get(node) ?? 0) === 0) {
        const found = dfs(node);
        if (found) return found;
      }
    }
    return null;
  };

  while (true) {
    const cycleIndices = findCycleEdgeIndices(kept);
    if (!cycleIndices || cycleIndices.length === 0) break;

    let weakestIdx = cycleIndices[0]!;
    for (const idx of cycleIndices) {
      const curr = kept[idx]!;
      const best = kept[weakestIdx]!;
      const currScore = curr.evidencePages.length * 1000 + curr.rationale.length;
      const bestScore = best.evidencePages.length * 1000 + best.rationale.length;
      if (currScore < bestScore) {
        weakestIdx = idx;
      }
    }

    const [removed] = kept.splice(weakestIdx, 1);
    if (removed) dropped.push(removed);
  }

  return { acyclic: [...kept, ...related], dropped };
}

export interface UnderstandingResult {
  status: "COMPLETED" | "NEEDS_REVIEW";
  chapterId?: string;
  topicsCount: number;
  problems?: string[];
}

export class UnderstandingAgent {
  constructor(private readonly router: ModelRouter = modelRouter) {}

  private buildSkeletonText(usablePages: IDocumentPage[]): string {
    return usablePages
      .map((p) => {
        const label = p.printedLabel ?? String(p.pdfIndex + 1);
        const headings =
          p.assets.headings.length > 0
            ? p.assets.headings.map((h) => `[H${h.level}] ${h.text}`).join(" | ")
            : "None";
        const opening = p.textDisplay
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(0, 4)
          .join(" ")
          .slice(0, 320);
        return `Page ${label} (pdfIndex=${p.pdfIndex}):\n  Headings: ${headings}\n  Opening: ${opening}`;
      })
      .join("\n\n");
  }

  async analyzeAndPersist(params: {
    jobId: string;
    documentId: string;
    subjectId: string;
    subjectCode: string;
    curriculum?: string;
    usablePages: IDocumentPage[];
    config: RunConfig;
    analysisVersion?: number;
  }): Promise<UnderstandingResult> {
    const {
      jobId,
      documentId,
      subjectId,
      subjectCode,
      usablePages,
      config,
      curriculum = "NCTB-HSC",
      analysisVersion = 1,
    } = params;

    if (usablePages.length === 0) {
      return {
        status: "NEEDS_REVIEW",
        topicsCount: 0,
        problems: ["No usable pages available for chapter understanding"],
      };
    }

    const subjectMod = getSubjectModule(subjectCode);
    const labelIdx = buildPageLabelIndex(usablePages);
    const usablePagesList = usablePages
      .map((p) => p.printedLabel ?? String(p.pdfIndex + 1))
      .join(", ");
    const skeletonText = this.buildSkeletonText(usablePages);

    // --- Pass A: Outline (with validator feedback retry, max 2 retries) ---
    let outline: ChapterOutline | null = null;
    let feedback: string | null = null;
    let lastProblems: string[] = [];

    for (let attempt = 0; attempt < 3; attempt++) {
      const prompt = await promptLoaderService.render("understanding/outline.md.njk", {
        subjectName: subjectMod.nameEn,
        curriculum,
        usablePagesList,
        skeletonText,
        subjectOverlay: subjectMod.promptOverlay("understand"),
        feedback,
      });

      const res = await this.router.generateStructured({
        role: "understanding",
        system: prompt.system,
        user: prompt.user,
        schema: ChapterOutlineSchema,
        tracking: {
          jobId,
          documentId,
          agent: "understanding",
          node: "outline",
          promptName: prompt.name,
          promptVersion: prompt.version,
          maxCostUsd: config.maxCostUsd,
          modelOverrides: config.models,
        },
      });

      const check = validateChapterOutline(res.parsed, usablePages);
      if (check.valid) {
        outline = res.parsed;
        break;
      }

      lastProblems = check.problems;
      feedback = check.problems.join("\n");
    }

    if (!outline) {
      return {
        status: "NEEDS_REVIEW",
        topicsCount: 0,
        problems: lastProblems,
      };
    }

    // --- Pass B: Parallel per-section detail extraction ---
    const sectionAnalyses = await Promise.all(
      outline.topics.map(async (topic) => {
        const startIdx = resolvePrintedLabel(topic.printedStart, labelIdx) ?? usablePages[0]!.pdfIndex;
        const endIdx =
          resolvePrintedLabel(topic.printedEnd, labelIdx) ??
          usablePages[usablePages.length - 1]!.pdfIndex;

        const sectionPages = usablePages.filter(
          (p) => p.pdfIndex >= startIdx && p.pdfIndex <= endIdx
        );
        const pagesForPrompt = sectionPages.length > 0 ? sectionPages : [usablePages[0]!];
        const textbookXml = formatTextbookPagesXml(
          pagesForPrompt.map((p) => ({
            pdfIndex: p.pdfIndex,
            printedLabel: p.printedLabel,
            text: p.textDisplay,
          }))
        );

        const prompt = await promptLoaderService.render("understanding/section.md.njk", {
          subjectName: subjectMod.nameEn,
          topicKey: topic.key,
          topicTitleBn: topic.titleBn,
          printedStart: topic.printedStart,
          printedEnd: topic.printedEnd,
          textbookXml,
          subjectOverlay: subjectMod.promptOverlay("understand"),
        });

        const res = await this.router.generateStructured({
          role: "understanding",
          system: prompt.system,
          user: prompt.user,
          schema: SectionAnalysisSchema,
          tracking: {
            jobId,
            documentId,
            agent: "understanding",
            node: "section_detail",
            promptName: prompt.name,
            promptVersion: prompt.version,
            maxCostUsd: config.maxCostUsd,
            modelOverrides: config.models,
          },
        });

        return res.parsed;
      })
    );

    const analysisByKey = new Map<string, SectionAnalysis>();
    for (const sa of sectionAnalyses) {
      analysisByKey.set(sa.topicKey, sa);
    }

    // --- Pass C: Global reconciliation & prerequisite DAG ---
    const compactSummaries = outline.topics.map((t) => {
      const sa = analysisByKey.get(t.key);
      return {
        key: t.key,
        titleBn: t.titleBn,
        printedStart: t.printedStart,
        printedEnd: t.printedEnd,
        summaryBn: sa?.summaryBn ?? t.titleBn,
        mentions: sa?.mentions ?? [],
      };
    });

    const reconcilePrompt = await promptLoaderService.render("understanding/reconcile.md.njk", {
      subjectName: subjectMod.nameEn,
      chapterTitleBn: outline.chapterTitleBn,
      topicSummariesJson: JSON.stringify(compactSummaries, null, 2),
    });

    const reconcileRes = await this.router.generateStructured({
      role: "understanding",
      system: reconcilePrompt.system,
      user: reconcilePrompt.user,
      schema: ReconciliationOutputSchema,
      tracking: {
        jobId,
        documentId,
        agent: "understanding",
        node: "reconcile",
        promptName: reconcilePrompt.name,
        promptVersion: reconcilePrompt.version,
        maxCostUsd: config.maxCostUsd,
        modelOverrides: config.models,
      },
    });

    const droppedKeys = new Set(reconcileRes.parsed.duplicateKeysToMerge.map((m) => m.dropKey));
    const finalTopics: TopicOutlineItem[] = outline.topics.filter((t) => !droppedKeys.has(t.key));
    const validKeySet = new Set(finalTopics.map((t) => t.key));

    const validDeps = reconcileRes.parsed.dependencies.filter(
      (d) => validKeySet.has(d.topicKey) && validKeySet.has(d.requiresKey) && d.topicKey !== d.requiresKey
    );
    const { acyclic } = removeDagCycles(validDeps);

    // --- Persist Chapter, Topics, Dependencies, and KnowledgeItems atomically ---
    const docObjectId = new Types.ObjectId(documentId);
    const subjObjectId = new Types.ObjectId(subjectId);
    const pageStart = usablePages[0]!.pdfIndex;
    const pageEnd = usablePages[usablePages.length - 1]!.pdfIndex;

    const chapterId = await withTransaction(async (session) => {
      const chapter = await chapterRepository.upsertChapter(
        {
          documentId: docObjectId,
          subjectId: subjObjectId,
          titleBn: reconcileRes.parsed.chapterTitleBn || outline.chapterTitleBn,
          titleEn: outline.chapterTitleEn ?? null,
          overviewBn: reconcileRes.parsed.overviewBn,
          analysisVersion,
          pageStart,
          pageEnd,
        },
        session
      );

      const chObjId = chapter._id as Types.ObjectId;
      const savedTopicMap = new Map<string, ITopic>();

      // Insert top-level topics first, then children (to resolve parentTopicId)
      const topLevel = finalTopics.filter((t) => !t.parentKey || !validKeySet.has(t.parentKey));
      const children = finalTopics.filter((t) => t.parentKey && validKeySet.has(t.parentKey));

      let pos = 0;
      for (const t of [...topLevel, ...children]) {
        const sa = analysisByKey.get(t.key);
        const start = resolvePrintedLabel(t.printedStart, labelIdx) ?? pageStart;
        const end = resolvePrintedLabel(t.printedEnd, labelIdx) ?? pageEnd;
        const parentDoc = t.parentKey ? savedTopicMap.get(t.parentKey) : undefined;

        const saved = await topicRepository.upsertTopic(
          {
            chapterId: chObjId,
            parentTopicId: parentDoc ? (parentDoc._id as Types.ObjectId) : null,
            key: t.key,
            titleBn: t.titleBn,
            titleEn: t.titleEn ?? null,
            summaryBn: sa?.summaryBn ?? t.titleBn,
            position: pos++,
            pageStart: start,
            pageEnd: Math.max(start, end),
            printedStart: t.printedStart,
            printedEnd: t.printedEnd,
            analysisVersion,
            pipelineStage: "PENDING",
          },
          session
        );
        savedTopicMap.set(t.key, saved);
      }

      // Also upsert any subtopics discovered inside Pass B that weren't already in Pass A
      for (const t of finalTopics) {
        const sa = analysisByKey.get(t.key);
        const parentTopic = savedTopicMap.get(t.key);
        if (!sa || !parentTopic) continue;

        for (const sub of sa.subtopics) {
          if (savedTopicMap.has(sub.key)) continue;
          const sStart = resolvePrintedLabel(sub.printedStart, labelIdx) ?? parentTopic.pageStart;
          const sEnd = resolvePrintedLabel(sub.printedEnd, labelIdx) ?? parentTopic.pageEnd;
          const savedSub = await topicRepository.upsertTopic(
            {
              chapterId: chObjId,
              parentTopicId: parentTopic._id as Types.ObjectId,
              key: sub.key,
              titleBn: sub.titleBn,
              summaryBn: sub.summaryBn,
              position: pos++,
              pageStart: sStart,
              pageEnd: Math.max(sStart, sEnd),
              printedStart: sub.printedStart,
              printedEnd: sub.printedEnd,
              analysisVersion,
              pipelineStage: "PENDING",
            },
            session
          );
          savedTopicMap.set(sub.key, savedSub);
        }
      }

      // Persist cycle-free dependencies
      const depInputs: UpsertDependencyInput[] = [];
      for (const d of acyclic) {
        const tDoc = savedTopicMap.get(d.topicKey);
        const rDoc = savedTopicMap.get(d.requiresKey);
        if (!tDoc || !rDoc) continue;
        const evIndices = d.evidencePages
          .map((lbl) => resolvePrintedLabel(lbl, labelIdx))
          .filter((n): n is number => n !== null);
        depInputs.push({
          chapterId: chObjId,
          topicId: tDoc._id as Types.ObjectId,
          requiresTopicId: rDoc._id as Types.ObjectId,
          kind: d.kind,
          rationale: d.rationale,
          evidencePages: evIndices,
        });
      }
      await topicRepository.replaceChapterDependencies(chObjId, depInputs, session);

      // Persist knowledge items (only citing pages present in document)
      const knowledgeInputs: CreateKnowledgeItemInput[] = [];
      for (const t of finalTopics) {
        const tDoc = savedTopicMap.get(t.key);
        const sa = analysisByKey.get(t.key);
        if (!tDoc || !sa) continue;

        for (const item of sa.items) {
          const pdfIdx = resolvePrintedLabel(item.printedPage, labelIdx);
          if (pdfIdx === null) continue; // drop items without valid page citation
          knowledgeInputs.push({
            chapterId: chObjId,
            topicId: tDoc._id as Types.ObjectId,
            itemType: item.itemType,
            titleBn: item.titleBn,
            contentBn: item.contentBn,
            latex: item.latex ?? null,
            payload: item.payload ?? {},
            confidence: item.confidence,
            sourcePages: {
              printedPages: [item.printedPage],
              pdfIndices: [pdfIdx],
            },
          });
        }
      }
      await knowledgeRepository.replaceForChapter(chObjId, knowledgeInputs, session);

      return String(chObjId);
    });

    return {
      status: "COMPLETED",
      chapterId,
      topicsCount: finalTopics.length,
    };
  }
}

export const understandingAgent = new UnderstandingAgent();
