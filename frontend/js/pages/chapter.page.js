import { formatService } from "../services/format.service.js";
import { learningService } from "../services/learning.service.js";
import { alertUi } from "../ui/alert.ui.js";
import { clearElement, createEl } from "../ui/dom.ui.js";
import { renderNavbar, requireAuthenticatedPage } from "../ui/navbar.ui.js";

function renderTopicGrid(container, topics, chapterId, emptyText) {
  clearElement(container);
  if (!topics || topics.length === 0) {
    container.appendChild(createEl("div", { className: "empty-state", text: emptyText }));
    return;
  }

  for (const t of topics) {
    const tierInfo = formatService.tierBadge(t.practiceTier);
    const qc = t.questionsAvailable ?? { core: 0, standard: 0, advanced: 0 };
    const totalQ = (qc.core ?? 0) + (qc.standard ?? 0) + (qc.advanced ?? 0);

    const badges = createEl("div", { className: "chip-list" }, [
      createEl("span", { className: `badge ${tierInfo.badgeClass}`, text: t.tierLabelBn || tierInfo.labelBn }),
      t.important
        ? createEl("span", { className: "badge badge-status-warn", text: "গুরুত্বপূর্ণ" })
        : null,
    ]);

    const card = createEl("article", { className: "topic-card" }, [
      createEl("div", { className: "stack-list" }, [
        badges,
        createEl("h3", {
          attrs: { style: "margin-bottom: 0;" },
          text: `${t.key} ${t.titleBn}`,
        }),
        createEl("div", { className: "doc-meta" }, [
          createEl("span", { text: `পৃষ্ঠা: ${t.pages}` }),
          createEl("span", {
            text: `যাচাইকৃত প্রশ্ন: ${formatService.toBanglaDigits(totalQ)}টি`,
          }),
        ]),
      ]),
      createEl("a", {
        className: "btn btn-primary btn-sm",
        attrs: { href: `./topic.html?id=${encodeURIComponent(t.topicId)}&chapterId=${encodeURIComponent(chapterId)}` },
        text: "অধ্যয়ন ও অনুশীলন করুন",
      }),
    ]);

    container.appendChild(card);
  }
}

async function initChapterPage() {
  const user = await requireAuthenticatedPage("../index.html");
  if (!user) return;

  const navbarMount = document.getElementById("navbar-mount");
  renderNavbar({ mount: navbarMount, activePage: "dashboard", rootPrefix: "../", user });

  const alertBox = document.getElementById("chapter-alert");
  const params = new URLSearchParams(window.location.search);
  const chapterId = params.get("id");

  if (!chapterId) {
    alertUi.show(alertBox, "কোনো অধ্যায় নির্বাচন করা হয়নি।", "error");
    return;
  }

  try {
    const data = await learningService.getChapterAnalysis(chapterId);
    const ch = data.chapter;

    document.title = `${ch.titleBn} — HSC শিখন সহায়ক`;
    document.getElementById("chapter-title").textContent = ch.titleBn;
    document.getElementById("chapter-meta").textContent =
      `বিষয়: ${ch.subject} • পৃষ্ঠা সীমা: ${ch.pageRange}`;
    document.getElementById("chapter-overview").textContent = ch.overviewBn;

    const totalsEl = document.getElementById("chapter-totals");
    clearElement(totalsEl);
    totalsEl.appendChild(
      createEl("span", {
        className: "badge badge-status-active",
        text: `মোট টপিক: ${formatService.toBanglaDigits(data.totals?.topics ?? 0)}`,
      })
    );
    totalsEl.appendChild(
      createEl("span", {
        className: "badge badge-status-ok",
        text: `মোট প্রশ্ন: ${formatService.toBanglaDigits(data.totals?.questions ?? 0)}`,
      })
    );

    const unreadable = data.unreadablePages ?? [];
    const warnBox = document.getElementById("unreadable-warning");
    if (unreadable.length > 0) {
      warnBox.hidden = false;
      warnBox.textContent = `সতর্কতা: ${unreadable.map((p) => formatService.toBanglaDigits(p)).join(", ")} নং পৃষ্ঠাগুলো স্পষ্টভাবে পড়া যায়নি।`;
    }

    const coreList = data.learningTiers?.foundationalConcepts ?? [];
    const stdList = data.learningTiers?.standardPracticeTopics ?? [];
    const advList = data.learningTiers?.advancedPracticeTopics ?? [];

    const allById = new Map(
      [...coreList, ...stdList, ...advList].map((t) => [t.topicId, t])
    );

    const pathBox = document.getElementById("recommended-path");
    clearElement(pathBox);
    (data.recommendedPath ?? []).forEach((tid, idx) => {
      const topic = allById.get(tid);
      if (!topic) return;
      pathBox.appendChild(
        createEl("a", {
          className: "btn btn-secondary btn-sm",
          attrs: { href: `./topic.html?id=${encodeURIComponent(tid)}&chapterId=${encodeURIComponent(chapterId)}` },
          text: `${formatService.toBanglaDigits(idx + 1)}. ${topic.key} ${topic.titleBn}`,
        })
      );
    });

    renderTopicGrid(
      document.getElementById("tier-core-list"),
      coreList,
      chapterId,
      "এই স্তরে কোনো টপিক নেই।"
    );
    renderTopicGrid(
      document.getElementById("tier-standard-list"),
      stdList,
      chapterId,
      "এই স্তরে কোনো টপিক নেই।"
    );
    renderTopicGrid(
      document.getElementById("tier-advanced-list"),
      advList,
      chapterId,
      "এই স্তরে কোনো টপিক নেই।"
    );
  } catch (err) {
    alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
  }
}

void initChapterPage();
