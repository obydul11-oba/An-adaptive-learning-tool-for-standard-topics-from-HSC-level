const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

const TIER_MAP = {
  CORE: { labelBn: "মৌলিক ধারণা", badgeClass: "badge-core" },
  STANDARD: { labelBn: "নিয়মিত অনুশীলন", badgeClass: "badge-standard" },
  ADVANCED: { labelBn: "উচ্চতর অনুশীলন", badgeClass: "badge-advanced" },
};

const STATUS_MAP = {
  UPLOADED: "আপলোড সম্পন্ন",
  QUEUED: "সারিবদ্ধ (Queued)",
  PROCESSING: "পৃষ্ঠা প্রক্রিয়াকরণ চলছে",
  ANALYZING: "অধ্যায় বিশ্লেষণ চলছে",
  GENERATING_QUESTIONS: "প্রশ্ন তৈরি হচ্ছে",
  VERIFYING: "যাচাইকরণ চলছে",
  COMPLETED: "সম্পন্ন",
  PARTIALLY_COMPLETED: "আংশিক সম্পন্ন",
  NEEDS_REVIEW: "পর্যালোচনা প্রয়োজন",
  FAILED: "ব্যর্থ হয়েছে",
};

const CONCEPT_TYPE_MAP = {
  DEFINITION: "সংজ্ঞা",
  LAW: "সূত্র / বিধি",
  PRINCIPLE: "নীতি",
  FORMULA: "গাণিতিক সূত্র",
  REACTION: "রাসায়নিক বিক্রিয়া",
  EXAMPLE: "উদাহরণ",
  TABLE: "সারণি",
  FIGURE: "চিত্র",
};

/**
 * Layer 2 (Domain): Bengali number, tier, status, and error message formatters.
 */
export const formatService = {
  toBanglaDigits(value) {
    return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
  },

  tierBadge(tier) {
    return TIER_MAP[tier] ?? { labelBn: tier, badgeClass: "badge-standard" };
  },

  conceptTypeLabelBn(type) {
    return CONCEPT_TYPE_MAP[type] ?? type;
  },

  selfAssessmentLabelBn(val) {
    if (val === "UNDERSTOOD") return "ভালোভাবে বুঝেছি";
    if (val === "NEED_MORE_PRACTICE") return "আরও অনুশীলন দরকার";
    if (val === "CONFUSED") return "স্পষ্ট নয়";
    return "-";
  },

  statusLabelBn(status) {
    return STATUS_MAP[status] ?? status;
  },

  statusBadgeClass(status) {
    if (status === "COMPLETED") return "badge badge-status-ok";
    if (status === "PARTIALLY_COMPLETED" || status === "NEEDS_REVIEW") return "badge badge-status-warn";
    if (status === "FAILED") return "badge badge-status-err";
    return "badge badge-status-active";
  },

  formatDateBn(isoString) {
    if (!isoString) return "";
    try {
      return new Intl.DateTimeFormat("bn-BD", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(isoString));
    } catch {
      return isoString;
    }
  },

  extractErrorMessage(err) {
    if (!err) return "একটি অজানা সমস্যা হয়েছে।";
    if (err.details && Array.isArray(err.details) && err.details.length > 0) {
      const first = err.details[0];
      if (first?.message) return `${err.message} (${first.message})`;
    }
    return err.message ?? "অনুরোধ সম্পন্ন করা যায়নি।";
  },
};
