import { formatService } from "../services/format.service.js";
import { progressService } from "../services/progress.service.js";
import { alertUi } from "../ui/alert.ui.js";
import { clearElement, createEl } from "../ui/dom.ui.js";
import { renderNavbar, requireAuthenticatedPage } from "../ui/navbar.ui.js";

async function initProgressPage() {
  const user = await requireAuthenticatedPage("../index.html");
  if (!user) return;

  renderNavbar({
    mount: document.getElementById("navbar-mount"),
    activePage: "progress",
    rootPrefix: "../",
    user,
  });

  const alertBox = document.getElementById("progress-alert");

  try {
    const data = await progressService.getMyProgress();
    const totals = data.totals ?? { attempted: 0, correct: 0, accuracy: 0 };

    document.getElementById("stat-attempted").textContent = formatService.toBanglaDigits(totals.attempted ?? 0);
    document.getElementById("stat-correct").textContent = formatService.toBanglaDigits(totals.correct ?? 0);
    const accPct = Math.round((totals.accuracy ?? 0) * 100);
    document.getElementById("stat-accuracy").textContent = `${formatService.toBanglaDigits(accPct)}%`;

    if (data.nextSuggestedTopic) {
      document.getElementById("suggested-card").hidden = false;
      document.getElementById("suggested-title").textContent = data.nextSuggestedTopic.titleBn;
      document
        .getElementById("suggested-link")
        .setAttribute("href", `./topic.html?id=${encodeURIComponent(data.nextSuggestedTopic.topicId)}`);
    }

    const masteryBox = document.getElementById("topics-mastery-list");
    clearElement(masteryBox);
    const topics = data.topics ?? [];

    if (topics.length === 0) {
      masteryBox.appendChild(
        createEl("div", {
          className: "empty-state",
          text: "এখনো কোনো টপিক অনুশীলন করা হয়নি। ড্যাশবোর্ড থেকে একটি অধ্যায় খুলে প্রশ্ন সমাধান করুন।",
        })
      );
    } else {
      for (const t of topics) {
        const pct = Math.round((t.accuracy ?? 0) * 100);
        const card = createEl("article", { className: "doc-card" }, [
          createEl("div", { className: "doc-card-top" }, [
            createEl("div", {}, [
              createEl("h3", { attrs: { style: "margin-bottom: 0.25rem;" }, text: t.titleBn }),
              createEl("div", { className: "doc-meta" }, [
                createEl("span", { text: `প্রচেষ্টা: ${formatService.toBanglaDigits(t.attempted)}` }),
                createEl("span", { text: `সঠিক: ${formatService.toBanglaDigits(t.correct)}` }),
                createEl("span", { text: `নির্ভুলতা: ${formatService.toBanglaDigits(pct)}%` }),
                createEl("span", { text: formatService.formatDateBn(t.lastAttemptAt) }),
              ]),
            ]),
            createEl("span", { className: "badge badge-status-active", text: t.statusBn }),
          ]),
          createEl("div", { className: "progress-track" }, [
            createEl("div", {
              className: "progress-fill",
              attrs: { style: `width: ${Math.max(0, Math.min(100, pct))}%;` },
            }),
          ]),
          createEl("div", { className: "doc-actions" }, [
            createEl("a", {
              className: "btn btn-secondary btn-sm",
              attrs: { href: `./topic.html?id=${encodeURIComponent(t.topicId)}` },
              text: "টপিক অনুশীলন করুন",
            }),
          ]),
        ]);
        masteryBox.appendChild(card);
      }
    }

    const recentWrap = document.getElementById("recent-activity-wrap");
    clearElement(recentWrap);
    const recent = data.recentActivity ?? [];
    if (recent.length === 0) {
      recentWrap.appendChild(
        createEl("div", { className: "empty-state", text: "সাম্প্রতিক কোনো অনুশীলনের রেকর্ড নেই।" })
      );
    } else {
      const table = createEl("table", { className: "data-table" }, [
        createEl("thead", {}, [
          createEl("tr", {}, [
            createEl("th", { text: "সময়" }),
            createEl("th", { text: "ফলাফল" }),
            createEl("th", { text: "আত্ম-মূল্যায়ন" }),
            createEl("th", { text: "অ্যাকশন" }),
          ]),
        ]),
      ]);
      const tbody = createEl("tbody");
      for (const item of recent) {
        const resultText =
          item.isCorrect === true
            ? "সঠিক"
            : item.isCorrect === false
              ? "ভুল"
              : "স্ব-মূল্যায়িত";
        tbody.appendChild(
          createEl("tr", {}, [
            createEl("td", { text: formatService.formatDateBn(item.attemptedAt) }),
            createEl("td", { text: resultText }),
            createEl("td", { text: formatService.selfAssessmentLabelBn(item.selfAssessment) }),
            createEl("td", {}, [
              createEl("a", {
                attrs: { href: `./topic.html?id=${encodeURIComponent(item.topicId)}` },
                text: "টপিকে যান",
              }),
            ]),
          ])
        );
      }
      table.appendChild(tbody);
      recentWrap.appendChild(table);
    }
  } catch (err) {
    alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
  }
}

void initProgressPage();
