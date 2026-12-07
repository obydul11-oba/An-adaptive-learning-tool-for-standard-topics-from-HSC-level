import { documentService } from "../services/document.service.js";
import { formatService } from "../services/format.service.js";
import { pollerService } from "../services/poller.service.js";
import { alertUi } from "../ui/alert.ui.js";
import { clearElement, createEl } from "../ui/dom.ui.js";
import { renderNavbar, requireAuthenticatedPage } from "../ui/navbar.ui.js";

async function initDashboardPage() {
  const user = await requireAuthenticatedPage("../index.html");
  if (!user) return;

  const navbarMount = document.getElementById("navbar-mount");
  renderNavbar({ mount: navbarMount, activePage: "dashboard", rootPrefix: "../", user });

  const alertBox = document.getElementById("dashboard-alert");
  const heading = document.getElementById("welcome-heading");
  const subtitle = document.getElementById("dashboard-subtitle");
  const subjectSelect = document.getElementById("subject-select");
  const uploadForm = document.getElementById("upload-form");
  const uploadSubmit = document.getElementById("upload-submit");
  const docsContainer = document.getElementById("documents-list");
  const refreshDocsBtn = document.getElementById("refresh-docs-btn");
  const loadMoreBtn = document.getElementById("load-more-btn");

  const activeJobIdle = document.getElementById("active-job-idle");
  const activeJobPanel = document.getElementById("active-job-panel");
  const jobStageLabel = document.getElementById("job-stage-label");
  const jobStatusBadge = document.getElementById("job-status-badge");
  const jobProgressBar = document.getElementById("job-progress-bar");
  const jobMessageBn = document.getElementById("job-message-bn");
  const jobTopicsMeta = document.getElementById("job-topics-meta");

  heading.textContent = `স্বাগতম, ${user.displayName}`;
  subtitle.textContent = `${user.email} • দৈনিক আপলোড সীমা: ${formatService.toBanglaDigits(user.dailyUploadQuota)}টি PDF`;

  let nextCursor = null;
  let loadedDocs = [];
  let stopActivePoller = null;

  function stopPolling() {
    if (stopActivePoller) {
      stopActivePoller();
      stopActivePoller = null;
    }
  }

  window.addEventListener("beforeunload", stopPolling);

  function renderJobProgress(job) {
    activeJobIdle.hidden = true;
    activeJobPanel.hidden = false;

    const pct = Math.max(0, Math.min(100, Number(job.progress?.percent ?? 0)));
    jobStageLabel.textContent = `ধাপ: ${job.stage || "-"} (${formatService.toBanglaDigits(pct)}%)`;
    jobStatusBadge.textContent = formatService.statusLabelBn(job.status);
    jobStatusBadge.className = formatService.statusBadgeClass(job.status);
    jobProgressBar.style.width = `${pct}%`;
    jobMessageBn.textContent = job.progress?.messageBn || "";

    const total = job.progress?.topicsTotal ?? 0;
    const ready = job.progress?.topicsReady ?? 0;
    jobTopicsMeta.textContent =
      total > 0
        ? `প্রস্তুত টপিক: ${formatService.toBanglaDigits(ready)} / ${formatService.toBanglaDigits(total)}`
        : "";
  }

  function trackJob(jobId) {
    stopPolling();
    stopActivePoller = pollerService.startJobPolling(jobId, {
      onUpdate: renderJobProgress,
      onDone: async (job) => {
        renderJobProgress(job);
        await loadDocuments({ append: false });
        if (job.status === "COMPLETED") {
          alertUi.show(alertBox, "অধ্যায় বিশ্লেষণ ও প্রশ্ন যাচাইকরণ সম্পন্ন হয়েছে।", "success");
        }
      },
      onError: (err) => {
        alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
      },
    });
  }

  function renderDocuments() {
    clearElement(docsContainer);
    if (loadedDocs.length === 0) {
      docsContainer.appendChild(
        createEl("div", {
          className: "empty-state",
          text: "এখনো কোনো PDF আপলোড করা হয়নি। ওপরের ফর্ম থেকে প্রথম অধ্যায় আপলোড করুন।",
        })
      );
      return;
    }

    for (const doc of loadedDocs) {
      const actions = createEl("div", { className: "doc-actions" });

      if (documentService.canOpenChapter(doc)) {
        actions.appendChild(
          createEl("a", {
            className: "btn btn-primary btn-sm",
            attrs: { href: `./chapter.html?id=${encodeURIComponent(doc.chapterId)}` },
            text: "অধ্যায় দেখুন",
          })
        );
      }

      if (documentService.canRetry(doc.status)) {
        actions.appendChild(
          createEl("button", {
            className: "btn btn-secondary btn-sm",
            attrs: { type: "button" },
            text: "আবার চেষ্টা করুন",
            onClick: async (e) => {
              const btn = e.currentTarget;
              btn.disabled = true;
              try {
                const res = await documentService.retryDocument(doc.id);
                alertUi.show(alertBox, "ডকুমেন্টটি পুনরায় প্রক্রিয়াকরণের জন্য পাঠানো হয়েছে।", "info");
                if (res?.jobId) trackJob(res.jobId);
                await loadDocuments({ append: false });
              } catch (err) {
                alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
                btn.disabled = false;
              }
            },
          })
        );
      }

      actions.appendChild(
        createEl("button", {
          className: "btn btn-danger btn-sm",
          attrs: { type: "button" },
          text: "মুছে ফেলুন",
          onClick: async (e) => {
            if (!window.confirm(`"${doc.title || doc.originalFilename}" মুছে ফেলতে চান?`)) return;
            const btn = e.currentTarget;
            btn.disabled = true;
            try {
              await documentService.deleteDocument(doc.id);
              alertUi.show(alertBox, "ডকুমেন্ট সফলভাবে মুছে ফেলা হয়েছে।", "success");
              await loadDocuments({ append: false });
            } catch (err) {
              alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
              btn.disabled = false;
            }
          },
        })
      );

      const pr = doc.pageReport;
      const qualityText = pr
        ? `পৃষ্ঠা: ${formatService.toBanglaDigits(doc.pageCount)} (ভালো: ${formatService.toBanglaDigits(pr.good ?? 0)}, মোটামুটি: ${formatService.toBanglaDigits(pr.fair ?? 0)}, অপাঠ্য: ${formatService.toBanglaDigits(pr.unreadable ?? 0)})`
        : `পৃষ্ঠা: ${formatService.toBanglaDigits(doc.pageCount)}`;

      const card = createEl("article", { className: "doc-card" }, [
        createEl("div", { className: "doc-card-top" }, [
          createEl("div", {}, [
            createEl("h3", {
              attrs: { style: "margin-bottom: 0.25rem;" },
              text: doc.title || doc.originalFilename,
            }),
            createEl("div", { className: "doc-meta" }, [
              createEl("span", { text: `বিষয়: ${doc.subject?.code ?? "-"}` }),
              createEl("span", { text: qualityText }),
              createEl("span", { text: formatService.formatDateBn(doc.createdAt) }),
            ]),
          ]),
          createEl("span", {
            className: formatService.statusBadgeClass(doc.status),
            text: formatService.statusLabelBn(doc.status),
          }),
        ]),
        doc.statusMessageBn ? createEl("p", { className: "form-hint", text: doc.statusMessageBn }) : null,
        actions,
      ]);

      docsContainer.appendChild(card);
    }
  }

  async function loadSubjects() {
    clearElement(subjectSelect);
    try {
      const subjects = await documentService.listSubjects();
      if (subjects.length === 0) {
        subjectSelect.appendChild(createEl("option", { attrs: { value: "" }, text: "কোনো সক্রিয় বিষয় নেই" }));
        return;
      }
      for (const s of subjects) {
        subjectSelect.appendChild(
          createEl("option", {
            attrs: { value: s.code },
            text: `${s.nameBn} (${s.nameEn}) — ${s.curriculum}`,
          })
        );
      }
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    }
  }

  async function loadDocuments({ append = false } = {}) {
    try {
      const res = await documentService.listDocuments({
        limit: 20,
        cursor: append ? nextCursor : null,
      });
      loadedDocs = append ? [...loadedDocs, ...(res.items ?? [])] : (res.items ?? []);
      nextCursor = res.nextCursor ?? null;
      loadMoreBtn.hidden = !nextCursor;
      renderDocuments();
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    }
  }

  uploadForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    alertUi.clear(alertBox);
    uploadSubmit.disabled = true;

    try {
      const fileInput = document.getElementById("pdf-file");
      const titleInput = document.getElementById("doc-title");
      const file = fileInput.files?.[0];
      const res = await documentService.uploadPdf({
        file,
        subjectCode: subjectSelect.value,
        title: titleInput.value,
      });

      if (res.duplicate) {
        alertUi.show(alertBox, "এই PDF-টি আপনি আগেই আপলোড করেছেন; পূর্বের ফলাফল দেখানো হচ্ছে।", "info");
      } else {
        alertUi.show(alertBox, "PDF আপলোড হয়েছে! বিশ্লেষণ চলছে...", "success");
      }

      uploadForm.reset();
      if (res.jobId) trackJob(res.jobId);
      await loadDocuments({ append: false });
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    } finally {
      uploadSubmit.disabled = false;
    }
  });

  refreshDocsBtn.addEventListener("click", () => void loadDocuments({ append: false }));
  loadMoreBtn.addEventListener("click", () => void loadDocuments({ append: true }));

  await Promise.all([loadSubjects(), loadDocuments({ append: false })]);
}

void initDashboardPage();
