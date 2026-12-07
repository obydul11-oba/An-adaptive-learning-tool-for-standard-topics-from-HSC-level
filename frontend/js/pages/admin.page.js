import { adminService } from "../services/admin.service.js";
import { formatService } from "../services/format.service.js";
import { alertUi } from "../ui/alert.ui.js";
import { clearElement, createEl } from "../ui/dom.ui.js";
import { renderNavbar, requireAdminPage } from "../ui/navbar.ui.js";

async function initAdminPage() {
  const user = await requireAdminPage("../index.html", "./dashboard.html");
  if (!user) return;

  renderNavbar({
    mount: document.getElementById("navbar-mount"),
    activePage: "admin",
    rootPrefix: "../",
    user,
  });

  const alertBox = document.getElementById("admin-alert");
  const statusSelect = document.getElementById("queue-status");
  const refreshBtn = document.getElementById("refresh-queue-btn");
  const queueList = document.getElementById("review-queue-list");
  const loadMoreBtn = document.getElementById("load-more-queue");

  const auditForm = document.getElementById("runs-audit-form");
  const auditDocInput = document.getElementById("audit-doc-id");
  const runsSummary = document.getElementById("runs-summary");
  const runsTableWrap = document.getElementById("runs-table-wrap");

  let nextCursor = null;
  let queueItems = [];

  async function inspectDocumentRuns(documentId) {
    alertUi.clear(alertBox);
    auditDocInput.value = documentId;
    clearElement(runsSummary);
    clearElement(runsTableWrap);
    runsSummary.hidden = true;

    try {
      const data = await adminService.getDocumentRuns(documentId);
      const s = data.summary;
      runsSummary.hidden = false;

      const stats = [
        { label: "মোট LLM রান", value: String(s.runsCount) },
        {
          label: "মোট টোকেন (In / Out)",
          value: `${s.totalInputTokens} / ${s.totalOutputTokens}`,
        },
        {
          label: "মোট খরচ / অনুমোদিত প্রশ্ন",
          value: `$${s.totalCostUsd} (${s.verifiedQuestionsCount}টি, প্রতি প্রশ্ন: ${s.costPerApprovedQuestionUsd !== null ? "$" + s.costPerApprovedQuestionUsd : "N/A"})`,
        },
      ];

      for (const st of stats) {
        runsSummary.appendChild(
          createEl("div", { className: "stat-card" }, [
            createEl("div", { className: "stat-value", attrs: { style: "font-size: 1.15rem;" }, text: st.value }),
            createEl("div", { className: "stat-label", text: st.label }),
          ])
        );
      }

      if (!data.runs || data.runs.length === 0) {
        runsTableWrap.appendChild(
          createEl("div", { className: "empty-state", text: "এই ডকুমেন্টের কোনো AgentRun রেকর্ড নেই।" })
        );
        return;
      }

      const table = createEl("table", { className: "data-table" }, [
        createEl("thead", {}, [
          createEl("tr", {}, [
            createEl("th", { text: "Agent / Node" }),
            createEl("th", { text: "Model" }),
            createEl("th", { text: "Tokens" }),
            createEl("th", { text: "Cost (USD)" }),
            createEl("th", { text: "Latency" }),
            createEl("th", { text: "Outcome" }),
          ]),
        ]),
      ]);
      const tbody = createEl("tbody");
      for (const r of data.runs) {
        tbody.appendChild(
          createEl("tr", {}, [
            createEl("td", { text: `${r.agent} / ${r.node}` }),
            createEl("td", { text: `${r.provider}:${r.model}` }),
            createEl("td", { text: `${r.inputTokens} / ${r.outputTokens}` }),
            createEl("td", { text: `$${Number(r.costUsd).toFixed(5)}` }),
            createEl("td", { text: `${r.latencyMs}ms` }),
            createEl("td", { text: r.outcome }),
          ])
        );
      }
      table.appendChild(tbody);
      runsTableWrap.appendChild(table);
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    }
  }

  function renderQueue() {
    clearElement(queueList);
    if (queueItems.length === 0) {
      queueList.appendChild(
        createEl("div", { className: "empty-state", text: "নির্বাচিত স্ট্যাটাসে কোনো প্রশ্ন নেই।" })
      );
      return;
    }

    for (const q of queueItems) {
      const checksBox = createEl("div", { className: "chip-list" });
      for (const c of q.checks ?? []) {
        checksBox.appendChild(
          createEl("span", {
            className: `check-pill ${c.passed ? "check-pass" : "check-fail"}`,
            text: `${c.passed ? "PASS" : "FAIL"} ${c.checkName} (${c.severity})`,
          })
        );
      }

      const noteInput = createEl("input", {
        className: "form-input",
        attrs: { type: "text", placeholder: "রিভিউ নোট (ঐচ্ছিক)" },
      });

      const editPanel = createEl("div", { className: "card", attrs: { hidden: "hidden" } });
      const editQInput = createEl("textarea", { className: "form-textarea", attrs: { rows: "2" } });
      editQInput.value = q.questionBn ?? "";
      const editShortInput = createEl("textarea", { className: "form-textarea", attrs: { rows: "2" } });
      editShortInput.value = q.solution?.shortAnswerBn ?? "";
      const editFinalInput = createEl("input", {
        className: "form-input",
        attrs: { type: "text", value: q.solution?.finalAnswer ?? "" },
      });

      const saveEditBtn = createEl("button", {
        className: "btn btn-primary btn-sm",
        attrs: { type: "button" },
        text: "নতুন ভার্সন সংরক্ষণ ও অনুমোদন",
        onClick: async () => {
          saveEditBtn.disabled = true;
          try {
            const res = await adminService.editAndApproveQuestion(q.id, {
              questionBn: editQInput.value,
              shortAnswerBn: editShortInput.value,
              finalAnswer: editFinalInput.value,
              note: noteInput.value,
            });
            alertUi.show(
              alertBox,
              `নতুন ভার্সন v${res.version} অনুমোদিত হয়েছে।`,
              "success"
            );
            await loadQueue({ append: false });
          } catch (err) {
            alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
          } finally {
            saveEditBtn.disabled = false;
          }
        },
      });

      editPanel.appendChild(createEl("div", { className: "form-group" }, [
        createEl("label", { className: "form-label", text: "প্রশ্ন (questionBn)" }),
        editQInput,
      ]));
      editPanel.appendChild(createEl("div", { className: "form-group" }, [
        createEl("label", { className: "form-label", text: "সংক্ষিপ্ত উত্তর (shortAnswerBn)" }),
        editShortInput,
      ]));
      editPanel.appendChild(createEl("div", { className: "form-group" }, [
        createEl("label", { className: "form-label", text: "চূড়ান্ত উত্তর (finalAnswer)" }),
        editFinalInput,
      ]));
      editPanel.appendChild(saveEditBtn);

      const approveBtn = createEl("button", {
        className: "btn btn-primary btn-sm",
        attrs: { type: "button" },
        text: "অনুমোদন (APPROVE)",
        onClick: async () => {
          approveBtn.disabled = true;
          try {
            await adminService.approveQuestion(q.id, noteInput.value);
            alertUi.show(alertBox, "প্রশ্নটি VERIFIED হিসেবে অনুমোদিত হয়েছে।", "success");
            await loadQueue({ append: false });
          } catch (err) {
            alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
            approveBtn.disabled = false;
          }
        },
      });

      const rejectBtn = createEl("button", {
        className: "btn btn-danger btn-sm",
        attrs: { type: "button" },
        text: "বাতিল (REJECT)",
        onClick: async () => {
          rejectBtn.disabled = true;
          try {
            await adminService.rejectQuestion(q.id, noteInput.value);
            alertUi.show(alertBox, "প্রশ্নটি REJECTED হিসেবে চিহ্নিত হয়েছে।", "info");
            await loadQueue({ append: false });
          } catch (err) {
            alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
            rejectBtn.disabled = false;
          }
        },
      });

      const toggleEditBtn = createEl("button", {
        className: "btn btn-secondary btn-sm",
        attrs: { type: "button" },
        text: "সম্পাদনা (EDIT)",
        onClick: () => {
          editPanel.hidden = !editPanel.hidden;
        },
      });

      const inspectRunsBtn = createEl("button", {
        className: "btn btn-secondary btn-sm",
        attrs: { type: "button" },
        text: "খরচ অডিট",
        onClick: () => void inspectDocumentRuns(q.documentId),
      });

      const card = createEl("article", { className: "question-card" }, [
        createEl("div", { className: "doc-card-top" }, [
          createEl("div", { className: "chip-list" }, [
            createEl("span", { className: "badge badge-status-active", text: `${q.qtype} • L${q.internalLevel}` }),
            createEl("span", { className: "badge badge-status-warn", text: `${q.status} (v${q.version})` }),
          ]),
          createEl("span", { className: "form-hint", text: `Doc: ${q.documentId}` }),
        ]),
        createEl("p", { attrs: { style: "font-weight: 600;" }, text: q.questionBn }),
        q.solution
          ? createEl("p", { className: "form-hint", text: `সমাধান: ${q.solution.shortAnswerBn}` })
          : null,
        checksBox,
        noteInput,
        createEl("div", { className: "doc-actions" }, [
          approveBtn,
          rejectBtn,
          toggleEditBtn,
          inspectRunsBtn,
        ]),
        editPanel,
      ]);

      queueList.appendChild(card);
    }
  }

  async function loadQueue({ append = false } = {}) {
    try {
      const res = await adminService.getReviewQueue({
        status: statusSelect.value,
        limit: 20,
        cursor: append ? nextCursor : null,
      });
      queueItems = append ? [...queueItems, ...(res.items ?? [])] : (res.items ?? []);
      nextCursor = res.nextCursor ?? null;
      loadMoreBtn.hidden = !nextCursor;
      renderQueue();
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    }
  }

  statusSelect.addEventListener("change", () => void loadQueue({ append: false }));
  refreshBtn.addEventListener("click", () => void loadQueue({ append: false }));
  loadMoreBtn.addEventListener("click", () => void loadQueue({ append: true }));
  auditForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void inspectDocumentRuns(auditDocInput.value);
  });

  await loadQueue({ append: false });
}

void initAdminPage();
