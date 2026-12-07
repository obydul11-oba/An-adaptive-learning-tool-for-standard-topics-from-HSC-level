import { PracticeTier } from "../schemas/enums.js";

export interface TierLabelSpec {
  practiceTier: PracticeTier;
  labelEn: string;
  labelBn: string;
}

export const TIER_LABELS_BY_LEVEL: Record<1 | 2 | 3, TierLabelSpec> = {
  1: {
    practiceTier: "CORE",
    labelEn: "Core Concepts",
    labelBn: "মূল ধারণা",
  },
  2: {
    practiceTier: "STANDARD",
    labelEn: "Standard Practice",
    labelBn: "নিয়মিত অনুশীলন",
  },
  3: {
    practiceTier: "ADVANCED",
    labelEn: "Advanced Practice",
    labelBn: "উচ্চতর অনুশীলন",
  },
};

export const TIER_LABELS_BY_CODE: Record<PracticeTier, TierLabelSpec> = {
  CORE: TIER_LABELS_BY_LEVEL[1],
  STANDARD: TIER_LABELS_BY_LEVEL[2],
  ADVANCED: TIER_LABELS_BY_LEVEL[3],
};

export const STUDENT_UI_BADGES = {
  essential: {
    labelEn: "Important Learning Topics",
    labelBn: "গুরুত্বপূর্ণ অংশ",
  },
  priorityPath: {
    labelEn: "Recommended learning path",
    labelBn: "প্রস্তাবিত শিক্ষণ ক্রম",
  },
} as const;

export const DISTRIBUTION_PRESETS = {
  balanced: { 1: 0.5, 2: 0.35, 3: 0.15 },
  gentle_ramp: { 1: 0.6, 2: 0.3, 3: 0.1 },
  exam_oriented: { 1: 0.4, 2: 0.35, 3: 0.25 },
} as const;

export function levelToPracticeTier(level: 1 | 2 | 3 | null | undefined): TierLabelSpec {
  return TIER_LABELS_BY_LEVEL[level ?? 1];
}
