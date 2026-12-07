import { formatService } from "../services/format.service.js";
import { learningService } from "../services/learning.service.js";
import { alertUi } from "../ui/alert.ui.js";
import { clearElement, createEl } from "../ui/dom.ui.js";
import { renderNavbar, requireAuthenticatedPage } from "../ui/navbar.ui.js";

function buildSolutionBox(sol) {
  const box = createEl("div", { className: "solution-box" });

  box.appendChild(
    createEl("div", { className: "section-header", attrs: { style: "margin-bottom: 0;" } }, [
      createEl("strong", { text: "সমাধান" }),
      createEl("span", {
        className: "badge badge-status-ok",
        text: sol.verification?.badgeBn || "স্বয়ংক্রিয়ভাবে যাচাইকৃত",
      }),
    ])
  );

  if (sol.shortAnswerBn) {
    box.appendChild(createEl("p", {}, [createEl("strong", { text: "সংক্ষিপ্ত উত্তর: " }), sol.shortAnswerBn]));
  }

  if (Array.isArray(sol.steps) && sol.steps.length > 0) {
    const ol = createEl("ol", { className: "step-list" });
    for (const st of sol.steps) {
      const li = createEl("li", {}, [
        createEl("strong", { text: `${st.titleBn}: ` }),
        st.bodyBn,
        st.latex ? createEl("div", { className: "formula-box", text: st.latex }) : null,
      ]);
      ol.appendChild(li);
    }
    box.appendChild(ol);
  }

  if (Array.isArray(sol.cqPartSolutions) && sol.cqPartSolutions.length > 0) {
    const cqBox = createEl("div", { className: "stack-list" });
    for (const part of sol.cqPartSolutions) {
      cqBox.appendChild(
        createEl("div", {}, [
          createEl("strong", { text: `${part.label}) ` }),
          part.shortAnswerBn ?? "",
        ])
      );
    }
    box.appendChild(cqBox);
  }

  if (sol.finalAnswer) {
    box.appendChild(createEl("p", {}, [createEl("strong", { text: "চূড়ান্ত উত্তর: " }), sol.finalAnswer]));
  }

  if (sol.explanationBn) {
    box.appendChild(createEl("p", { className: "form-hint", text: sol.explanationBn }));
  }

  const refPages = sol.textbookReference?.pages ?? [];
  if (refPages.length > 0 || sol.textbookReference?.supportingQuote) {
    box.appendChild(
      createEl("p", {
        className: "form-hint",
        text: `পাঠ্যবই সূত্র (পৃষ্ঠা ${refPages.join(", ")})${sol.textbookReference?.supportingQuote ? `: "${sol.textbookReference.supportingQuote}"` : ""}`,
      })
    );
  }

  return box;
}

function renderQuestionCard(q, alertBox) {
  const card = createEl("article", { className: "question-card" });
  const tierInfo = formatService.tierBadge(q.practiceTier);
  const startTime = Date.now();
  let solutionViewed = false;

  const header = createEl("div", { className: "section-header", attrs: { style: "margin-bottom: 0;" } }, [
    createEl("div", { className: "chip-list" }, [
      createEl("span", { className: `badge ${tierInfo.badgeClass}`, text: q.tierLabelBn || tierInfo.labelBn }),
      createEl("span", { className: "badge badge-status-active", text: q.typeLabelBn || q.type }),
      q.marks ? createEl("span", { className: "badge badge-status-warn", text: `মান: ${formatService.toBanglaDigits(q.marks)}` }) : null,
    ]),
    q.sourcePages?.length
      ? createEl("span", { className: "form-hint", text: `পৃষ্ঠা: ${q.sourcePages.join(", ")}` })
      : null,
  ]);

  card.appendChild(header);
  card.appendChild(createEl("p", { attrs: { style: "font-weight: 600;" }, text: q.questionBn }));

  // CQ sub-questions
  if (Array.isArray(q.cqParts) && q.cqParts.length > 0) {
    const partsBox = createEl("div", { className: "stack-list" });
    for (const part of q.cqParts) {
      partsBox.appendChild(
        createEl("div", {}, [
          createEl("strong", { text: `${part.label}) ` }),
          `${part.textBn} (${formatService.toBanglaDigits(part.marks)})`,
        ])
      );
    }
    card.appendChild(partsBox);
  }

  const radioName = `mcq-${q.id}`;
  let answerInput = null;
  let selfAssessSelect = null;

  if (q.type === "MCQ" && Array.isArray(q.optionsBn)) {
    const optList = createEl("div", { className: "option-list" });
    const bnLabels = ["ক", "খ", "গ", "ঘ"];
    q.optionsBn.forEach((optText, idx) => {
      const radio = createEl("input", {
        attrs: { type: "radio", name: radioName, value: String(idx) },
      });
      const label = createEl("label", { className: "option-item" }, [
        radio,
        createEl("strong", { text: `${bnLabels[idx] ?? idx + 1}.` }),
        createEl("span", { text: optText }),
      ]);
      optList.appendChild(label);
    });
    card.appendChild(optList);
  } else {
    answerInput = createEl("textarea", {
      className: "form-textarea",
      attrs: { rows: "2", placeholder: "এখানে আপনার উত্তর বা গাণিতিক মান লিখুন..." },
    });
    selfAssessSelect = createEl("select", { className: "form-select" }, [
      createEl("option", { attrs: { value: "" }, text: "আত্ম-মূল্যায়ন (ঐচ্ছিক)" }),
      createEl("option", { attrs: { value: "UNDERSTOOD" }, text: "ভালোভাবে বুঝেছি" }),
      createEl("option", { attrs: { value: "NEED_MORE_PRACTICE" }, text: "আরও অনুশীলন দরকার" }),
      createEl("option", { attrs: { value: "CONFUSED" }, text: "এখনও স্পষ্ট নয়" }),
    ]);
    card.appendChild(answerInput);
    card.appendChild(selfAssessSelect);
  }

  const attemptFeedback = createEl("div");
  const solutionContainer = createEl("div");
  const reportBox = createEl("div", { attrs: { hidden: "hidden" } });

  const submitBtn = createEl("button", {
    className: "btn btn-primary btn-sm",
    attrs: { type: "button" },
    text: "উত্তর জমা দিন",
    onClick: async () => {
      clearElement(attemptFeedback);
      submitBtn.disabled = true;
      try {
        const elapsed = Math.round((Date.now() - startTime) / 1000);
        let selectedOption = null;
        if (q.type === "MCQ") {
          const checked = card.querySelector(`input[name="${radioName}"]:checked`);
          if (!checked) {
            alertUi.show(attemptFeedback, "অনুগ্রহ করে একটি অপশন নির্বাচন করুন।", "error");
            submitBtn.disabled = false;
            return;
          }
          selectedOption = Number(checked.value);
        }

        const res = await learningService.submitAttempt(q.id, {
          selectedOption,
          answerText: answerInput ? answerInput.value : null,
          selfAssessment: selfAssessSelect ? selfAssessSelect.value || null : null,
          viewedSolution: solutionViewed,
          timeSpentS: elapsed,
        });

        if (res.isCorrect === true) {
          alertUi.show(attemptFeedback, "চমৎকার! আপনার উত্তর সঠিক হয়েছে।", "success");
        } else if (res.isCorrect === false) {
          alertUi.show(
            attemptFeedback,
            "উত্তরটি সঠিক হয়নি। নিচের 'সমাধান দেখুন' বাটনে ক্লিক করে ধাপগুলো মিলিয়ে নিন।",
            "error"
          );
        } else {
          alertUi.show(attemptFeedback, "আপনার অনুশীলন প্রচেষ্টা সংরক্ষণ করা হয়েছে।", "info");
        }
      } catch (err) {
        alertUi.show(attemptFeedback, formatService.extractErrorMessage(err), "error");
      } finally {
        submitBtn.disabled = false;
      }
    },
  });

  const solutionBtn = createEl("button", {
    className: "btn btn-secondary btn-sm",
    attrs: { type: "button" },
    text: "সমাধান দেখুন",
    onClick: async () => {
      if (solutionContainer.childElementCount > 0) {
        solutionContainer.hidden = !solutionContainer.hidden;
        solutionBtn.textContent = solutionContainer.hidden ? "সমাধান দেখুন" : "সমাধান লুকান";
        return;
      }
      solutionBtn.disabled = true;
      try {
        const sol = await learningService.getQuestionSolution(q.id);
        solutionViewed = true;
        solutionContainer.appendChild(buildSolutionBox(sol));
        solutionBtn.textContent = "সমাধান লুকান";
      } catch (err) {
        alertUi.show(attemptFeedback, formatService.extractErrorMessage(err), "error");
      } finally {
        solutionBtn.disabled = false;
      }
    },
  });

  const reportToggleBtn = createEl("button", {
    className: "btn btn-secondary btn-sm",
    attrs: { type: "button" },
    text: "সমস্যা রিপোর্ট",
    onClick: () => {
      reportBox.hidden = !reportBox.hidden;
    },
  });

  const reasonInput = createEl("input", {
    className: "form-input",
    attrs: { type: "text", placeholder: "প্রশ্ন বা উত্তরে কী ভুল আছে তা সংক্ষেপে লিখুন..." },
  });
  const sendReportBtn = createEl("button", {
    className: "btn btn-danger btn-sm",
    attrs: { type: "button" },
    text: "রিপোর্ট পাঠান",
    onClick: async () => {
      sendReportBtn.disabled = true;
      try {
        const res = await learningService.reportQuestion(q.id, reasonInput.value);
        reportBox.hidden = true;
        alertUi.show(alertBox, res.messageBn || "রিপোর্ট পাঠানো হয়েছে।", "info");
      } catch (err) {
        alertUi.show(attemptFeedback, formatService.extractErrorMessage(err), "error");
      } finally {
        sendReportBtn.disabled = false;
      }
    },
  });
  reportBox.appendChild(
    createEl("div", { className: "filter-bar", attrs: { style: "margin-top: 0.5rem;" } }, [
      reasonInput,
      sendReportBtn,
    ])
  );

  card.appendChild(
    createEl("div", { className: "doc-actions" }, [submitBtn, solutionBtn, reportToggleBtn])
  );
  card.appendChild(attemptFeedback);
  card.appendChild(solutionContainer);
  card.appendChild(reportBox);

  return card;
}

async function initTopicPage() {
  const user = await requireAuthenticatedPage("../index.html");
  if (!user) return;

  const navbarMount = document.getElementById("navbar-mount");
  renderNavbar({ mount: navbarMount, activePage: "dashboard", rootPrefix: "../", user });

  const alertBox = document.getElementById("topic-alert");
  const params = new URLSearchParams(window.location.search);
  const topicId = params.get("id");
  const queryChapterId = params.get("chapterId");

  if (!topicId) {
    alertUi.show(alertBox, "কোনো টপিক নির্বাচন করা হয়নি।", "error");
    return;
  }

  const filterTier = document.getElementById("filter-tier");
  const filterType = document.getElementById("filter-type");
  const questionsList = document.getElementById("questions-list");
  const loadMoreBtn = document.getElementById("load-more-questions");

  let nextCursor = null;

  async function loadQuestions({ append = false } = {}) {
    if (!append) clearElement(questionsList);
    try {
      const res = await learningService.getTopicQuestions(topicId, {
        tier: filterTier.value,
        type: filterType.value,
        limit: 20,
        cursor: append ? nextCursor : null,
      });
      const items = res.items ?? [];
      nextCursor = res.nextCursor ?? null;
      loadMoreBtn.hidden = !nextCursor;

      if (!append && items.length === 0) {
        questionsList.appendChild(
          createEl("div", {
            className: "empty-state",
            text: "নির্বাচিত ফিল্টারে এখনো কোনো যাচাইকৃত প্রশ্ন পাওয়া যায়নি।",
          })
        );
        return;
      }

      for (const q of items) {
        questionsList.appendChild(renderQuestionCard(q, alertBox));
      }
    } catch (err) {
      alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
    }
  }

  try {
    const detail = await learningService.getTopicDetail(topicId);
    document.title = `${detail.titleBn} — HSC শিখন সহায়ক`;

    const backChapterId = queryChapterId || detail.chapterId;
    if (backChapterId) {
      const backLink = document.getElementById("back-to-chapter");
      backLink.hidden = false;
      backLink.setAttribute("href", `./chapter.html?id=${encodeURIComponent(backChapterId)}`);
    }

    document.getElementById("topic-title").textContent = `${detail.key} ${detail.titleBn}`;
    document.getElementById("topic-page-meta").textContent = `পাঠ্যবই পৃষ্ঠা: ${detail.pages}`;
    document.getElementById("topic-summary").textContent = detail.summaryBn;

    const badges = document.getElementById("topic-badges");
    const tierInfo = formatService.tierBadge(detail.practiceTier);
    badges.appendChild(
      createEl("span", { className: `badge ${tierInfo.badgeClass}`, text: detail.tierLabelBn || tierInfo.labelBn })
    );
    if (detail.important) {
      badges.appendChild(createEl("span", { className: "badge badge-status-warn", text: "গুরুত্বপূর্ণ টপিক" }));
    }

    if (Array.isArray(detail.prerequisites) && detail.prerequisites.length > 0) {
      const prereqSection = document.getElementById("prereq-section");
      const prereqList = document.getElementById("prereq-list");
      prereqSection.hidden = false;
      for (const pre of detail.prerequisites) {
        prereqList.appendChild(
          createEl("a", {
            className: "btn btn-secondary btn-sm",
            attrs: { href: `./topic.html?id=${encodeURIComponent(pre.id)}&chapterId=${encodeURIComponent(backChapterId ?? "")}` },
            text: pre.titleBn,
          })
        );
      }
    }

    const conceptsList = document.getElementById("concepts-list");
    clearElement(conceptsList);
    if (!detail.keyConcepts || detail.keyConcepts.length === 0) {
      conceptsList.appendChild(
        createEl("div", { className: "empty-state", text: "এই টপিকের অতিরিক্ত কোনো সারসংক্ষেপ আইটেম নেই।" })
      );
    } else {
      for (const c of detail.keyConcepts) {
        conceptsList.appendChild(
          createEl("article", { className: "concept-card" }, [
            createEl("div", { className: "section-header", attrs: { style: "margin-bottom: 0.25rem;" } }, [
              createEl("strong", { text: c.titleBn }),
              createEl("span", {
                className: "badge badge-status-active",
                text: `${formatService.conceptTypeLabelBn(c.type)} • পৃষ্ঠা ${c.page}`,
              }),
            ]),
            createEl("p", { attrs: { style: "margin-bottom: 0;" }, text: c.contentBn }),
            c.latex ? createEl("div", { className: "formula-box", text: c.latex }) : null,
          ])
        );
      }
    }

    filterTier.addEventListener("change", () => void loadQuestions({ append: false }));
    filterType.addEventListener("change", () => void loadQuestions({ append: false }));
    loadMoreBtn.addEventListener("click", () => void loadQuestions({ append: true }));

    await loadQuestions({ append: false });
  } catch (err) {
    alertUi.show(alertBox, formatService.extractErrorMessage(err), "error");
  }
}

void initTopicPage();
