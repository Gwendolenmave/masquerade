import { COPY } from "./ui-copy.js";

const $ = (selector) => document.querySelector(selector);
const state = {
  step: 1,
  starterKit: null,
  personaSource: "preset",
  conversationSource: "preset",
  personaFiles: [],
  customPersonaFiles: [],
  imported: null,
  customImported: null,
  recommendations: null,
  localRecommendations: null,
  selectedCaseIds: new Set(),
  session: null,
  caseIndex: 0,
  reveal: null,
  codex: {
    checked: false,
    available: false,
    ready: false,
    authMode: null,
    planType: null,
    models: [],
  },
};

const roleOptions = ["identity", "relationship", "response-style", "core", "intimacy", "memory-policy"];

function inferRole(name) {
  const value = name.toLowerCase();
  if (value.includes("identity")) return "identity";
  if (value.includes("relationship")) return "relationship";
  if (value.includes("response-style") || value.includes("style")) return "response-style";
  if (value.includes("intimacy")) return "intimacy";
  if (value.includes("memory")) return "memory-policy";
  return "core";
}

function notice(message, kind = "info") {
  const element = $("#notice");
  element.textContent = message;
  element.dataset.kind = kind;
  element.hidden = false;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => { element.hidden = true; }, 6000);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
  return body;
}

function setStep(step) {
  state.step = step;
  document.querySelectorAll("[data-step]").forEach((element) => { element.hidden = Number(element.dataset.step) !== step; });
  document.querySelectorAll("[data-step-marker]").forEach((element) => {
    const marker = Number(element.dataset.stepMarker);
    element.classList.toggle("is-active", marker === step);
    element.classList.toggle("is-done", marker < step);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function maskLabel(candidateId) {
  const index = state.session?.candidateIds.indexOf(candidateId) ?? Number(candidateId.split("-").pop()) - 1;
  return `Guest ${String.fromCharCode(73 + Math.max(0, index))}`;
}

function formatScore(value) {
  return Number.isFinite(value) ? value.toFixed(2) : "—";
}

function selectedCases() {
  return state.recommendations.cases.filter((item) => state.selectedCaseIds.has(item.id));
}

function updateContinue() {
  $("#to-guests").disabled = !state.personaFiles.length || !state.recommendations || !state.selectedCaseIds.size;
  $("#case-count").textContent = state.recommendations ? `${state.selectedCaseIds.size} of ${state.recommendations.totalCandidates} scenes selected` : "";
}

function clonePersonaFiles(files) {
  return files.map((file) => ({ name: file.name, role: file.role, content: file.content }));
}

function defaultPack(recommendations) {
  return recommendations.packs.find((pack) => pack.id === "core" && pack.caseIds.length)
    || recommendations.packs.find((pack) => pack.caseIds.length)
    || recommendations.packs[0];
}

function applyRecommendations(recommendations, mode = "local") {
  state.recommendations = recommendations;
  const pack = defaultPack(recommendations);
  state.selectedCaseIds = new Set(pack?.caseIds || []);
  renderPacks();
  renderCases();
  $("#case-area").hidden = false;
  $("#restore-local-curation").hidden = mode !== "ai";
  if (mode === "ai") {
    const details = recommendations.curation;
    $("#curation-title").textContent = "AI-refined scene selection";
    $("#curation-status").textContent = `${details.selectedCount} scenes selected from ${details.candidateCountPresented} locally prepared candidates · requested ${details.requestedModel} · served model not independently verified.`;
  } else if (state.conversationSource === "preset") {
    $("#curation-title").textContent = "Included example selection";
    $("#curation-status").textContent = "Ready-made local recommendations for the included You-and-Arti conversation.";
  } else {
    $("#curation-title").textContent = "Local scene selection";
    $("#curation-status").textContent = "Deterministic recommendations ran on this computer. No conversation content was sent to a model.";
  }
  $("#ai-curation").hidden = state.conversationSource !== "import";
  updateContinue();
}

function populateParticipants(imported, preferredUserName) {
  const select = $("#user-name");
  select.replaceChildren();
  for (const participant of imported.participants) {
    const option = document.createElement("option");
    option.value = participant;
    option.textContent = participant;
    select.append(option);
  }
  if (preferredUserName && imported.participants.includes(preferredUserName)) select.value = preferredUserName;
  select.disabled = false;
}

function clearConversation() {
  state.imported = null;
  state.recommendations = null;
  state.localRecommendations = null;
  state.selectedCaseIds = new Set();
  $("#conversation-status").textContent = "Choose a conversation file to continue.";
  $("#user-name").replaceChildren(new Option("Import a conversation first", ""));
  $("#user-name").disabled = true;
  $("#case-area").hidden = true;
  updateContinue();
}

function renderPersonaFiles() {
  const host = $("#persona-list");
  host.replaceChildren();
  for (const [index, file] of state.personaFiles.entries()) {
    const row = document.createElement("div");
    row.className = "file-row";
    const name = document.createElement("span");
    name.textContent = file.name;
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Role for ${file.name}`);
    for (const role of roleOptions) {
      const option = document.createElement("option");
      option.value = role;
      option.textContent = role;
      option.selected = role === file.role;
      select.append(option);
    }
    select.disabled = state.personaSource === "preset";
    select.addEventListener("change", () => { state.personaFiles[index].role = select.value; });
    row.append(name, select);
    host.append(row);
  }
  if (state.personaFiles.some((file) => file.role === "memory-policy")) {
    const warning = document.createElement("p");
    warning.className = "hint";
    warning.textContent = "Memory-policy files are catalogued but deliberately excluded from ordinary chat prompts.";
    host.append(warning);
  }
  updateContinue();
}

async function onPersonaFiles(event) {
  state.customPersonaFiles = await Promise.all([...event.target.files].map(async (file) => ({
    name: file.name,
    role: inferRole(file.name),
    content: await file.text(),
  })));
  state.personaFiles = clonePersonaFiles(state.customPersonaFiles);
  $("#persona-preset-status").textContent = state.personaFiles.length
    ? `${state.personaFiles.length} custom persona file(s) loaded.`
    : "Choose one or more persona files.";
  renderPersonaFiles();
}

async function onConversationFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    $("#conversation-status").textContent = "Reading…";
    state.customImported = await api("/api/import", {
      method: "POST",
      body: JSON.stringify({ filename: file.name, content: await file.text() }),
    });
    state.imported = state.customImported;
    $("#conversation-status").textContent = `${state.imported.messageCount} usable turns · ${state.imported.format}`;
    populateParticipants(state.imported);
    await requestRecommendations();
  } catch (error) {
    state.imported = null;
    $("#conversation-status").textContent = "";
    notice(error.message, "error");
  }
}

async function requestRecommendations() {
  if (!state.imported || !$("#user-name").value) return;
  try {
    const recommendations = await api("/api/recommend", {
      method: "POST",
      body: JSON.stringify({ messages: state.imported.messages, userName: $("#user-name").value }),
    });
    state.localRecommendations = recommendations;
    applyRecommendations(recommendations, "local");
  } catch (error) {
    notice(error.message, "error");
  }
}

function selectPersonaSource(source) {
  state.personaSource = source;
  $("#persona-upload-panel").hidden = source !== "import";
  if (source === "preset") {
    state.personaFiles = clonePersonaFiles(state.starterKit?.persona.files || []);
    $("#persona-preset-status").textContent = state.starterKit
      ? `${state.starterKit.persona.displayName} · ${state.personaFiles.length} public prompt blocks loaded.`
      : "Loading the public Arti persona…";
  } else {
    state.personaFiles = clonePersonaFiles(state.customPersonaFiles);
    $("#persona-preset-status").textContent = state.personaFiles.length
      ? `${state.personaFiles.length} custom persona file(s) loaded.`
      : "Choose one or more persona files.";
  }
  renderPersonaFiles();
}

async function selectConversationSource(source) {
  state.conversationSource = source;
  $("#conversation-upload-panel").hidden = source !== "import";
  $("#participant-picker").hidden = source !== "import";
  if (source === "preset" && state.starterKit) {
    const preset = state.starterKit.conversation;
    state.imported = preset.imported;
    populateParticipants(state.imported, preset.userName);
    $("#conversation-status").textContent = `${preset.displayName} · ${state.imported.messageCount} usable turns`;
    state.localRecommendations = preset.recommendations;
    applyRecommendations(preset.recommendations, "local");
  } else if (source === "import" && state.customImported) {
    state.imported = state.customImported;
    populateParticipants(state.imported);
    $("#conversation-status").textContent = `${state.imported.messageCount} usable turns · ${state.imported.format}`;
    await requestRecommendations();
  } else if (source === "import") {
    clearConversation();
  }
}

async function requestAiCuration() {
  const baseUrl = $("#curator-base-url").value.trim();
  const model = $("#curator-model").value.trim();
  const apiKeyInput = $("#curator-api-key");
  const button = $("#run-ai-curation");
  if (!state.imported || state.conversationSource !== "import") return notice("Import your conversation before using AI curation.", "error");
  if (!baseUrl || !model) return notice("The curator needs a real API base URL and model.", "error");
  if (!$("#curator-consent").checked) return notice("Confirm that the reduced candidate scenes may be sent to this endpoint.", "error");

  button.disabled = true;
  button.textContent = "Curating…";
  try {
    const recommendations = await api("/api/curate", {
      method: "POST",
      body: JSON.stringify({
        messages: state.imported.messages,
        userName: $("#user-name").value,
        provider: { baseUrl, model, apiKey: apiKeyInput.value },
        settings: { timeoutMs: Number($("#timeout").value) * 1000 },
      }),
    });
    applyRecommendations(recommendations, "ai");
    notice(`AI curation selected ${recommendations.curation.selectedCount} scene(s).`);
  } catch (error) {
    notice(error.message, "error");
  } finally {
    apiKeyInput.value = "";
    $("#curator-consent").checked = false;
    button.disabled = false;
    button.textContent = "Let AI refine the two packs";
  }
}

function restoreLocalCuration() {
  if (state.localRecommendations) applyRecommendations(state.localRecommendations, "local");
}

async function initializeStarterKit() {
  try {
    state.starterKit = await api("/api/starter-kit");
    selectPersonaSource("preset");
    await selectConversationSource("preset");
  } catch (error) {
    document.querySelector('input[name="persona-source"][value="import"]').checked = true;
    document.querySelector('input[name="conversation-source"][value="import"]').checked = true;
    selectPersonaSource("import");
    await selectConversationSource("import");
    notice(`The starter kit could not be loaded: ${error.message}`, "error");
  }
}

const packText = {
  core: ["Core", "Identity, relationship, and response style only."],
  "core+intimacy": ["Core + intimacy", "Core persona with the intimacy section added."],
};

function renderPacks() {
  const host = $("#pack-list");
  host.replaceChildren();
  for (const pack of state.recommendations.packs) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pack-card";
    const [title, description] = packText[pack.id];
    const strong = document.createElement("strong");
    strong.textContent = title;
    const small = document.createElement("small");
    small.textContent = `${description} · ${pack.caseIds.length} scenes`;
    button.append(strong, small);
    button.addEventListener("click", () => {
      state.selectedCaseIds = new Set(pack.caseIds);
      renderCases();
      updateContinue();
      document.querySelectorAll(".pack-card").forEach((item) => item.classList.remove("is-selected"));
      button.classList.add("is-selected");
    });
    if (pack.caseIds.length === state.selectedCaseIds.size && pack.caseIds.every((id) => state.selectedCaseIds.has(id))) {
      button.classList.add("is-selected");
    }
    host.append(button);
  }
}

function renderCases() {
  const host = $("#case-list");
  host.replaceChildren();
  for (const caseItem of state.recommendations.cases) {
    const label = document.createElement("label");
    label.className = "case-row";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = state.selectedCaseIds.has(caseItem.id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) state.selectedCaseIds.add(caseItem.id); else state.selectedCaseIds.delete(caseItem.id);
      updateContinue();
    });
    const body = document.createElement("span");
    const text = document.createElement("span");
    text.className = "case-text";
    text.textContent = caseItem.target;
    const tags = document.createElement("small");
    tags.textContent = `${caseItem.profile} · ${caseItem.tags.join(" · ")}`;
    body.append(text, tags);
    label.append(checkbox, body);
    host.append(label);
  }
}

let providerCounter = 0;
function addProvider(defaults = {}) {
  providerCounter += 1;
  const host = $("#provider-list");
  const card = document.createElement("div");
  card.className = "provider-card";
  card.dataset.provider = String(providerCounter);
  card.innerHTML = `
    <div class="provider-number">${String(providerCounter).padStart(2, "0")}</div>
    <label class="provider-private-label">Private label<input data-field="label" autocomplete="off" placeholder="e.g. Go · GLM" value="${escapeAttribute(defaults.label || "")}"></label>
    <label class="provider-kind">Connection<select data-field="kind"><option value="api">API endpoint</option><option value="codex-subscription">Codex subscription</option></select></label>
    <label class="provider-base-url" data-api-only>API base URL<input data-field="baseUrl" type="url" autocomplete="off" placeholder="https://…/v1" value="${escapeAttribute(defaults.baseUrl || "")}"></label>
    <label class="provider-model">Model<input data-field="model" list="codex-model-options" autocomplete="off" placeholder="provider/model-id" value="${escapeAttribute(defaults.model || "")}"></label>
    <label class="provider-api-key" data-api-only>API key<input data-field="apiKey" type="password" autocomplete="new-password" placeholder="kept in memory only"></label>
    <button class="remove-provider" type="button" aria-label="Remove candidate">×</button>`;
  const kind = card.querySelector('[data-field="kind"]');
  kind.value = defaults.kind === "codex-subscription" ? "codex-subscription" : "api";
  kind.addEventListener("change", () => updateProviderMode(card));
  card.querySelector(".remove-provider").addEventListener("click", () => {
    if (host.children.length <= 2) return notice("At least two candidates are required.", "error");
    card.remove();
  });
  host.append(card);
  updateProviderMode(card, { check: false });
}

function escapeAttribute(value) {
  return String(value).replace(/[&"<>]/g, (character) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[character]);
}

function collectProviders() {
  return [...document.querySelectorAll("[data-provider]")].map((card) => ({
    kind: card.querySelector('[data-field="kind"]').value,
    label: card.querySelector('[data-field="label"]').value,
    baseUrl: card.querySelector('[data-field="kind"]').value === "codex-subscription"
      ? "codex-subscription://local"
      : card.querySelector('[data-field="baseUrl"]').value,
    model: card.querySelector('[data-field="model"]').value,
    apiKey: card.querySelector('[data-field="kind"]').value === "codex-subscription"
      ? ""
      : card.querySelector('[data-field="apiKey"]').value,
  }));
}

function updateProviderMode(card, { check = true } = {}) {
  const isCodex = card.querySelector('[data-field="kind"]').value === "codex-subscription";
  card.classList.toggle("is-codex", isCodex);
  card.querySelectorAll("[data-api-only]").forEach((field) => { field.hidden = isCodex; });
  const model = card.querySelector('[data-field="model"]');
  model.placeholder = isCodex ? "Check Codex to load models" : "provider/model-id";
  if (isCodex && check && !state.codex.checked) void checkCodexStatus();
}

function renderCodexStatus() {
  const status = $("#codex-status");
  const login = $("#login-codex");
  const fill = $("#fill-codex-guests");
  const options = $("#codex-model-options");
  options.replaceChildren();
  for (const model of state.codex.models || []) {
    const option = document.createElement("option");
    option.value = model.id;
    option.label = model.displayName;
    options.append(option);
  }
  if (!state.codex.checked) {
    status.textContent = "Not checked yet. The API endpoint option remains available.";
  } else if (!state.codex.available) {
    status.textContent = state.codex.error || "Codex is not available on this computer.";
  } else if (!state.codex.ready) {
    status.textContent = state.codex.authMode === "apiKey"
      ? "Codex is installed, but it is using usage-based API authentication. Sign in with ChatGPT to use subscription access."
      : "Codex is installed but not signed in with ChatGPT.";
  } else {
    const plan = state.codex.planType ? ` · ${state.codex.planType}` : "";
    status.textContent = `ChatGPT subscription ready${plan} · ${state.codex.models.length} model(s) available · Codex ${state.codex.codexVersion || "detected"}.`;
  }
  login.hidden = !(state.codex.available && !state.codex.ready);
  fill.hidden = !(state.codex.ready && state.codex.models.length >= 2);
}

async function checkCodexStatus({ announce = true } = {}) {
  const button = $("#check-codex");
  button.disabled = true;
  $("#codex-status").textContent = "Checking the local Codex app-server…";
  try {
    const result = await api("/api/codex/status");
    state.codex = { ...result, checked: true };
    renderCodexStatus();
    if (announce && result.ready) notice("Codex subscription is ready.");
    return result;
  } catch (error) {
    state.codex = { checked: true, available: false, ready: false, authMode: null, planType: null, models: [], error: error.message };
    renderCodexStatus();
    if (announce) notice(error.message, "error");
    return state.codex;
  } finally {
    button.disabled = false;
  }
}

async function loginCodex() {
  const button = $("#login-codex");
  const popup = window.open("about:blank", "masquerade-codex-login");
  button.disabled = true;
  try {
    const result = await api("/api/codex/login", { method: "POST", body: "{}" });
    if (result.alreadyReady) {
      popup?.close();
      await checkCodexStatus();
      return;
    }
    if (popup) popup.location.href = result.authUrl;
    else window.open(result.authUrl, "_blank", "noopener");
    $("#codex-status").textContent = "Finish signing in with ChatGPT in the opened tab…";
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const status = await checkCodexStatus({ announce: false });
      if (status.ready) {
        notice("ChatGPT subscription connected.");
        return;
      }
    }
    notice("The sign-in is still pending. Finish it, then choose Check this computer.", "error");
  } catch (error) {
    popup?.close();
    notice(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function codexModelsForGuests() {
  const effort = $("#codex-effort").value;
  return [...state.codex.models]
    .filter((model) => model.supportedReasoningEfforts.includes(effort))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
    .slice(0, 4);
}

function fillCodexGuests() {
  const models = codexModelsForGuests();
  if (models.length < 2) return notice("This Codex account needs at least two available models.", "error");
  const host = $("#provider-list");
  while (host.children.length < models.length) addProvider();
  const cards = [...host.querySelectorAll("[data-provider]")];
  models.forEach((model, index) => {
    const card = cards[index];
    card.querySelector('[data-field="kind"]').value = "codex-subscription";
    card.querySelector('[data-field="label"]').value = model.displayName;
    card.querySelector('[data-field="model"]').value = model.id;
    updateProviderMode(card, { check: false });
  });
  notice(`${models.length} Codex subscription candidates are ready.`);
}

async function beginRun() {
  const button = $("#begin-run");
  const providers = collectProviders();
  if (providers.some((item) => !item.model.trim())) return notice("Every candidate needs a model.", "error");
  if (providers.some((item) => item.kind === "api" && !item.baseUrl.trim())) return notice("Every API candidate needs a base URL.", "error");
  if (providers.some((item) => item.kind === "codex-subscription")) {
    const codex = state.codex.ready ? state.codex : await checkCodexStatus({ announce: false });
    if (!codex.ready) return notice("Connect a ChatGPT Codex subscription before starting these candidates.", "error");
    const availableModels = new Set(codex.models.map((model) => model.id));
    const unavailable = providers.find((item) => item.kind === "codex-subscription" && !availableModels.has(item.model.trim()));
    if (unavailable) return notice(`${unavailable.model} is not listed for this Codex account.`, "error");
    const effort = $("#codex-effort").value;
    const unsupported = providers.find((item) => {
      if (item.kind !== "codex-subscription") return false;
      return !codex.models.find((model) => model.id === item.model.trim())?.supportedReasoningEfforts.includes(effort);
    });
    if (unsupported) return notice(`${unsupported.model} does not support ${effort} reasoning for this account.`, "error");
  }
  setStep(3);
  $("#run-wait").hidden = false;
  $("#rating-room").hidden = true;
  button.disabled = true;
  try {
    state.session = await api("/api/run", {
      method: "POST",
      body: JSON.stringify({
        personaFiles: state.personaFiles,
        cases: selectedCases(),
        providers,
        settings: {
          temperature: $("#temperature").value,
          maxTokens: $("#max-tokens").value,
          timeoutMs: Number($("#timeout").value) * 1000,
          codexReasoningEffort: $("#codex-effort").value,
        },
      }),
    });
    const sessionUrl = new URL(window.location.href);
    sessionUrl.searchParams.set("session", state.session.id);
    window.history.replaceState({}, "", sessionUrl);
    // Remove keys from live form memory as soon as the calls finish.
    document.querySelectorAll('[data-field="apiKey"]').forEach((input) => { input.value = ""; });
    state.caseIndex = 0;
    $("#run-wait").hidden = true;
    $("#rating-room").hidden = false;
    renderRatingCase();
  } catch (error) {
    $("#run-wait").hidden = true;
    notice(error.message, "error");
    setStep(2);
  } finally {
    button.disabled = false;
  }
}

function renderContext(caseItem) {
  const host = $("#scene-context");
  host.replaceChildren();
  if (!caseItem.context.length) {
    host.textContent = "No prior turns.";
    return;
  }
  for (const message of caseItem.context) {
    const row = document.createElement("p");
    const role = document.createElement("strong");
    role.textContent = message.role === "user" ? "You" : "Persona";
    row.append(role, document.createTextNode(` ${message.text}`));
    host.append(row);
  }
}

function renderRatingCase() {
  const caseItem = state.session.cases[state.caseIndex];
  $("#case-position").textContent = `Scene ${state.caseIndex + 1} of ${state.session.cases.length}`;
  $("#previous-case").disabled = state.caseIndex === 0;
  $("#next-case").disabled = state.caseIndex === state.session.cases.length - 1;
  $("#scene-meta").textContent = `${caseItem.profile} · ${caseItem.tags.join(" · ")} · context ${caseItem.contextTurnCount}/10`;
  $("#scene-target").textContent = caseItem.target;
  renderContext(caseItem);
  const grid = $("#response-grid");
  grid.replaceChildren();
  for (const response of caseItem.responses) grid.append(responseCard(caseItem, response));
  renderProgress();
}

function responseCard(caseItem, response) {
  const card = document.createElement("article");
  card.className = "response-card";
  const title = document.createElement("h3");
  title.textContent = maskLabel(response.candidateId);
  const evidence = document.createElement("small");
  evidence.className = "response-evidence";
  evidence.textContent = response.status === "success" ? "Response received · identity sealed" : COPY.emptyChair;
  const output = document.createElement("div");
  output.className = "response-text";
  output.textContent = response.status === "success" ? response.text : (response.error || "Candidate call failed.");
  card.append(title, evidence, output);
  if (response.status !== "success") {
    card.classList.add("has-error");
    return card;
  }

  const controls = document.createElement("div");
  controls.className = "score-controls";
  const existing = caseItem.ratings?.[response.candidateId];
  for (const score of [5, 4, 3, 2, 0]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(score);
    button.title = score === 0 ? "Hard failure" : `Score ${score}`;
    if (existing?.score === score) button.classList.add("is-selected");
    button.addEventListener("click", async () => {
      try {
        const result = await api(`/api/sessions/${state.session.id}/ratings`, {
          method: "POST",
          body: JSON.stringify({
            caseId: caseItem.id,
            candidateId: response.candidateId,
            score,
            comment: note.value,
          }),
        });
        caseItem.ratings[response.candidateId] = { score, comment: note.value || null };
        state.session.progress = result.progress;
        controls.querySelectorAll("button").forEach((item) => item.classList.remove("is-selected"));
        button.classList.add("is-selected");
        renderProgress();
      } catch (error) { notice(error.message, "error"); }
    });
    controls.append(button);
  }
  const note = document.createElement("textarea");
  note.rows = 2;
  note.placeholder = COPY.privateNote;
  note.value = existing?.comment || "";
  note.dataset.caseId = caseItem.id;
  note.dataset.candidateId = response.candidateId;
  note.addEventListener("blur", async () => {
    const rating = caseItem.ratings?.[response.candidateId];
    if (!rating || (rating.comment || "") === note.value) return;
    try {
      note._savePromise = api(`/api/sessions/${state.session.id}/ratings`, {
        method: "POST",
        body: JSON.stringify({ caseId: caseItem.id, candidateId: response.candidateId, score: rating.score, comment: note.value }),
      });
      await note._savePromise;
      rating.comment = note.value || null;
    } catch (error) { notice(error.message, "error"); }
    finally { note._savePromise = null; }
  });
  card.append(controls, note);
  return card;
}

function renderProgress() {
  const progress = state.session.progress;
  $("#rating-progress").textContent = `${progress.completed} / ${progress.required} responses judged`;
  $("#reveal").disabled = !progress.readyToReveal;
}

async function reveal() {
  try {
    const currentCase = state.session.cases[state.caseIndex];
    const pendingNotes = [...document.querySelectorAll(".response-card textarea")].map(async (note) => {
      if (note._savePromise) await note._savePromise;
      const rating = currentCase.ratings?.[note.dataset.candidateId];
      if (!rating || (rating.comment || "") === note.value) return;
      await api(`/api/sessions/${state.session.id}/ratings`, {
        method: "POST",
        body: JSON.stringify({ caseId: currentCase.id, candidateId: note.dataset.candidateId, score: rating.score, comment: note.value }),
      });
      rating.comment = note.value || null;
    });
    await Promise.all(pendingNotes);
    state.reveal = await api(`/api/sessions/${state.session.id}/reveal`, { method: "POST", body: "{}" });
    renderReveal();
    setStep(4);
  } catch (error) { notice(error.message, "error"); }
}

function renderReveal() {
  const body = $("#summary-body");
  body.replaceChildren();
  for (const row of state.reveal.summary) {
    const tr = document.createElement("tr");
    const reportedModels = state.reveal.candidateMap[row.candidateId].providerReportedModels;
    const reported = reportedModels.length ? reportedModels.join(", ") : null;
    for (const value of [row.rank, maskLabel(row.candidateId), row.label, `${row.requestedModel} / ${reported || "not reported"}`, formatScore(row.average), row.hardFailures, row.wins]) {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.append(td);
    }
    body.append(tr);
  }
  const mapping = $("#mapping-list");
  mapping.replaceChildren();
  for (const candidateId of state.session.candidateIds) {
    const provider = state.reveal.candidateMap[candidateId];
    const item = document.createElement("div");
    item.innerHTML = `<strong>${maskLabel(candidateId)}</strong><span>${escapeHtml(provider.label)} · ${escapeHtml(provider.requestedModel)}</span>`;
    mapping.append(item);
  }
  $("#export-session").href = `/api/sessions/${state.session.id}/export`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function initializeCopy() {
  $("#choose-scenes").textContent = COPY.chooseScenes;
  $("#choose-guests").textContent = COPY.chooseGuests;
  $("#begin-run").textContent = COPY.begin;
  $("#sealed-title").textContent = COPY.sealed;
  $("#score-hint").textContent = COPY.scoreHint;
  $("#preparing-copy").textContent = COPY.preparing;
  $("#reveal").textContent = COPY.unmask;
  $("#revealed-title").textContent = COPY.revealed;
  $("#new-session").textContent = COPY.farewell;
}

async function restoreSessionFromUrl() {
  const sessionId = new URLSearchParams(window.location.search).get("session")?.trim();
  if (!sessionId) return false;
  if (!/^session_[A-Za-z0-9_-]+$/.test(sessionId)) throw new Error("The session link is invalid.");
  state.session = await api(`/api/sessions/${sessionId}`);
  state.caseIndex = 0;
  if (state.session.status === "revealed") {
    const candidateMap = Object.fromEntries(Object.entries(state.session.candidateMap).map(([candidateId, candidate]) => {
      const providerReportedModels = [...new Set(state.session.cases.map((caseItem) =>
        caseItem.responses.find((response) => response.candidateId === candidateId)?.providerReportedModel
      ).filter(Boolean))];
      return [candidateId, { ...candidate, providerReportedModels }];
    }));
    state.reveal = {
      id: state.session.id,
      status: state.session.status,
      candidateMap,
      summary: state.session.summary,
    };
    renderReveal();
    setStep(4);
    return true;
  }
  $("#run-wait").hidden = true;
  $("#rating-room").hidden = false;
  renderRatingCase();
  setStep(3);
  return true;
}

async function boot() {
  try {
    if (await restoreSessionFromUrl()) return;
  } catch (error) {
    window.history.replaceState({}, "", window.location.pathname);
    notice(`The saved session could not be restored: ${error.message}`, "error");
  }
  await initializeStarterKit();
}

initializeCopy();
addProvider();
addProvider();
$("#persona-files").addEventListener("change", onPersonaFiles);
$("#conversation-file").addEventListener("change", onConversationFile);
$("#user-name").addEventListener("change", requestRecommendations);
document.querySelectorAll('input[name="persona-source"]').forEach((input) => input.addEventListener("change", () => selectPersonaSource(input.value)));
document.querySelectorAll('input[name="conversation-source"]').forEach((input) => input.addEventListener("change", () => selectConversationSource(input.value)));
$("#run-ai-curation").addEventListener("click", requestAiCuration);
$("#restore-local-curation").addEventListener("click", restoreLocalCuration);
$("#to-guests").addEventListener("click", () => setStep(2));
$("#add-provider").addEventListener("click", () => addProvider());
$("#check-codex").addEventListener("click", checkCodexStatus);
$("#login-codex").addEventListener("click", loginCodex);
$("#fill-codex-guests").addEventListener("click", fillCodexGuests);
$("#begin-run").addEventListener("click", beginRun);
$("#previous-case").addEventListener("click", () => { state.caseIndex -= 1; renderRatingCase(); });
$("#next-case").addEventListener("click", () => { state.caseIndex += 1; renderRatingCase(); });
$("#reveal").addEventListener("click", reveal);
$("#new-session").addEventListener("click", () => { window.location.href = window.location.pathname; });
document.querySelectorAll("[data-back]").forEach((button) => button.addEventListener("click", () => setStep(Number(button.dataset.back))));
boot();
