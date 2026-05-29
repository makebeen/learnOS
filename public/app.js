const state = {
  questions: [],
  answers: {},
  analysis: null,
  filters: {
    topic: "",
    difficulty: "",
    q: ""
  }
};

const nodes = {
  topicFilter: document.querySelector("#topicFilter"),
  difficultyFilter: document.querySelector("#difficultyFilter"),
  searchInput: document.querySelector("#searchInput"),
  resetButton: document.querySelector("#resetButton"),
  mentorButton: document.querySelector("#mentorButton"),
  questionList: document.querySelector("#questionList"),
  scoreValue: document.querySelector("#scoreValue"),
  scoreMeta: document.querySelector("#scoreMeta"),
  topicBreakdown: document.querySelector("#topicBreakdown"),
  mentorOutput: document.querySelector("#mentorOutput")
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options
  });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return response.json();
}

function optionLabel(index) {
  return String.fromCharCode(65 + index);
}

function renderFilters(meta) {
  nodes.topicFilter.innerHTML = [
    "<option value=\"\">All topics</option>",
    ...meta.topics.map((topic) => `<option value="${topic}">${topic}</option>`)
  ].join("");
  nodes.difficultyFilter.innerHTML = [
    "<option value=\"\">All difficulty</option>",
    ...meta.difficulties.map((difficulty) => `<option value="${difficulty}">${difficulty}</option>`)
  ].join("");
}

function renderQuestions() {
  if (!state.questions.length) {
    nodes.questionList.innerHTML = "<section class=\"question-card\"><h3>No questions match these filters.</h3></section>";
    return;
  }

  nodes.questionList.innerHTML = state.questions.map((question) => {
    const statements = question.statements?.length
      ? `<ol class="statements">${question.statements.map((statement) => `<li>${statement}</li>`).join("")}</ol>`
      : "";
    const options = question.options.map((option, index) => `
      <label class="option">
        <input type="radio" name="${question.id}" value="${index}" ${Number(state.answers[question.id]) === index ? "checked" : ""}>
        <span><strong>${optionLabel(index)}.</strong> ${option}</span>
      </label>
    `).join("");

    return `
      <article class="question-card" data-question-id="${question.id}">
        <div class="question-meta">
          <span class="pill">${question.topic}</span>
          <span class="pill">${question.subtopic}</span>
          <span class="pill">${question.difficulty}</span>
          <span class="pill">${question.sourceType}</span>
        </div>
        <h3>${question.question}</h3>
        ${statements}
        <div class="options">${options}</div>
        <p class="explanation">${question.explanation}</p>
        <div class="question-actions">
          <button class="secondary reveal-button" type="button">Reveal Explanation</button>
        </div>
      </article>
    `;
  }).join("");
}

function renderAnalytics(analysis) {
  state.analysis = analysis;
  nodes.scoreValue.textContent = `${analysis.score}%`;
  nodes.scoreMeta.textContent = `${analysis.correct}/${analysis.attempted || 0} correct across ${analysis.total} questions`;
  nodes.topicBreakdown.innerHTML = analysis.topicBreakdown.map((topic) => `
    <div class="bar-row">
      <div class="bar-label">
        <span>${topic.topic}</span>
        <span>${topic.correct}/${topic.attempted || 0}</span>
      </div>
      <div class="bar"><span style="width: ${topic.accuracy}%"></span></div>
    </div>
  `).join("");
}

async function refreshQuestions() {
  const params = new URLSearchParams();
  Object.entries(state.filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  const data = await api(`/api/questions?${params.toString()}`);
  state.questions = data.questions;
  if (!nodes.topicFilter.options.length) renderFilters(data.meta);
  renderQuestions();
  await refreshAnalytics();
}

async function refreshAnalytics() {
  const analysis = await api("/api/attempt", {
    method: "POST",
    body: JSON.stringify({
      questionIds: state.questions.map((question) => question.id),
      answers: state.answers
    })
  });
  renderAnalytics(analysis);
}

nodes.questionList.addEventListener("change", async (event) => {
  if (event.target.matches("input[type='radio']")) {
    state.answers[event.target.name] = Number(event.target.value);
    await refreshAnalytics();
  }
});

nodes.questionList.addEventListener("click", (event) => {
  const button = event.target.closest(".reveal-button");
  if (!button) return;
  button.closest(".question-card").classList.toggle("revealed");
});

nodes.topicFilter.addEventListener("change", async (event) => {
  state.filters.topic = event.target.value;
  await refreshQuestions();
});

nodes.difficultyFilter.addEventListener("change", async (event) => {
  state.filters.difficulty = event.target.value;
  await refreshQuestions();
});

nodes.searchInput.addEventListener("input", async (event) => {
  state.filters.q = event.target.value.trim();
  await refreshQuestions();
});

nodes.resetButton.addEventListener("click", async () => {
  state.filters = { topic: "", difficulty: "", q: "" };
  nodes.topicFilter.value = "";
  nodes.difficultyFilter.value = "";
  nodes.searchInput.value = "";
  await refreshQuestions();
});

nodes.mentorButton.addEventListener("click", async () => {
  nodes.mentorOutput.textContent = "Thinking through your attempt...";
  const advice = await api("/api/mentor", {
    method: "POST",
    body: JSON.stringify({
      analysis: state.analysis,
      profile: {
        goal: "UPSC CSE Prelims",
        preference: "specific daily plan, no generic motivation"
      }
    })
  });
  nodes.mentorOutput.textContent = `[${advice.provider}]\n\n${advice.text}`;
});

refreshQuestions().catch((error) => {
  nodes.questionList.innerHTML = `<section class="question-card"><h3>${error.message}</h3></section>`;
});
