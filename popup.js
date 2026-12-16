import { isSensitive, needsSiteDomains, normaliseRule, requestTypes, ruleOrigins, scopes } from "./rules.js";

const element = (id) => document.getElementById(id);
const form = element("rule-form");
const list = element("rule-list");
const editor = element("editor");
const master = element("master");
const ruleSwitch = element("rule-switch");
const add = element("add");
const nameInput = element("name");
const valueInput = element("value");
const patternInput = element("pattern");
const sensitiveInput = element("sensitive");
const siteDomainsInput = element("site-domains");
const initiatorHostsInput = element("initiator-hosts");
const requestsInput = element("requests");
const scopeInput = element("scope");
const deleteButton = element("delete");

const patternHints = {
  exact: ["Hostname", "api.example.com", "Matches this hostname at any port."],
  wildcard: ["Wildcard pattern", "*.example.com", "Use *.example.com for subdomains or api-*.example.com for a single label."],
  regex: ["Regular expression", "^(api|staging)\\.example\\.com$", "Matches the whole hostname, ignoring case. Use Chrome’s RE2 syntax."],
};

let settings;
let editingId;
let busy = false;
const typeInputs = Object.entries(requestTypes).map(([type, label]) => {
  const wrapper = document.createElement("label");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.value = type;
  wrapper.append(checkbox, label);
  element("types").append(wrapper);
  return checkbox;
});

async function request(action, data) {
  const result = await chrome.runtime.sendMessage({ action, ...data });
  if (result.error) throw new Error(result.error);
  return result.settings;
}

function showError(message = "") {
  const alert = element("error");
  alert.textContent = message;
  alert.hidden = !message;
}

function setBusy(value) {
  busy = value;
  master.disabled = busy || !settings;
  ruleSwitch.disabled = busy;
  add.disabled = busy || !settings;
  for (const control of form.elements) control.disabled = busy;
  updateSensitivity();
}

function scopeLabel(rule) {
  const host = rule.scope === "any" ? scopes.any : rule.pattern;
  const destination = isSensitive(rule) ? `${host} · HTTPS` : host;
  if (rule.requests !== "some") return destination;
  return `${destination} · ${rule.types.length} selected ${rule.types.length === 1 ? "type" : "types"}`;
}

function ruleRow(rule, hasAccess) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "rule";
  button.addEventListener("click", () => {
    if (!busy) openEditor(rule);
  });
  const details = document.createElement("span");
  details.className = "rule-details";
  const header = document.createElement("span");
  header.className = "rule-header";
  const value = document.createElement("span");
  value.className = "rule-value";
  value.textContent = isSensitive(rule) ? "••••••" : (rule.value === "" ? "(empty)" : rule.value);
  header.append(rule.name + " = ", value);
  const scope = document.createElement("span");
  scope.className = "rule-scope";
  scope.textContent = scopeLabel(rule);
  details.append(header, scope);

  const state = document.createElement("span");
  state.className = "rule-state";
  const enabled = rule.enabled;
  state.dataset.active = enabled && hasAccess && !settings.paused;
  state.textContent = !enabled ? "Off" : !hasAccess ? "Needs access" : settings.paused ? "Paused" : "Active";

  const arrow = document.createElement("span");
  arrow.className = "chevron";
  arrow.textContent = "›";
  arrow.setAttribute("aria-hidden", "true");
  button.append(details, state, arrow);
  item.append(button);
  return item;
}

async function render() {
  const access = await Promise.all(settings.rules.map((rule) =>
    rule.enabled && chrome.permissions.contains({ origins: ruleOrigins(rule) })));
  const active = settings.paused ? 0 : access.filter(Boolean).length;
  master.setAttribute("aria-checked", String(!settings.paused));
  element("master-label").textContent = settings.paused ? "Paused" : "On";
  element("rule-count").textContent = `${active} active · ${settings.rules.length} saved`;
  element("rules").replaceChildren(...settings.rules.map((rule, index) => ruleRow(rule, access[index])));
  element("empty").hidden = settings.rules.length > 0;
  list.setAttribute("aria-busy", "false");
  renderRuleSwitch(settings.rules.find(({ id }) => id === editingId));
}

function renderRuleSwitch(rule) {
  ruleSwitch.hidden = !rule;
  if (!rule) return;
  ruleSwitch.setAttribute("aria-checked", String(rule.enabled));
  element("rule-switch-label").textContent = rule.enabled ? "On" : "Off";
}

function updateFields() {
  element("type-fields").hidden = requestsInput.value !== "some";
  const hint = patternHints[scopeInput.value];
  element("pattern-field").hidden = !hint;
  element("site-domains-field").hidden = !needsSiteDomains(scopeInput.value, patternInput.value.trim());
  element("initiator-field").hidden = scopeInput.value === "any";
  if (hint) {
    const [label, placeholder, help] = hint;
    element("pattern-label").textContent = label;
    patternInput.placeholder = placeholder;
    element("pattern-help").textContent = help;
  }
}

function updateSensitivity() {
  const automatic = isSensitive({ name: nameInput.value, value: valueInput.value });
  sensitiveInput.disabled = busy || automatic;
  valueInput.type = automatic || sensitiveInput.checked ? "password" : "text";
  element("sensitive-help").textContent = automatic
    ? "This header is treated as sensitive. Choose one exact hostname. The rule will use HTTPS."
    : "Mark tokens, passwords and other private values. Sensitive rules use HTTPS and one exact hostname.";
}

function openEditor(rule) {
  showError();
  editingId = rule?.id;
  element("editor-title").textContent = rule ? "Edit rule" : "New rule";
  nameInput.value = rule?.name ?? "";
  valueInput.value = rule?.value ?? "";
  requestsInput.value = rule?.requests ?? "all";
  scopeInput.value = rule?.scope ?? "any";
  patternInput.value = rule?.pattern ?? "";
  sensitiveInput.checked = rule?.sensitive ?? false;
  siteDomainsInput.value = rule?.siteDomains.join(", ") ?? "";
  initiatorHostsInput.value = rule?.initiatorHosts.join(", ") ?? "";
  for (const checkbox of typeInputs) checkbox.checked = rule?.types.includes(checkbox.value) ?? false;
  deleteButton.hidden = !rule;
  renderRuleSwitch(rule);
  updateFields();
  updateSensitivity();
  list.hidden = true;
  editor.hidden = false;
  nameInput.focus();
}

function closeEditor() {
  showError();
  editor.hidden = true;
  list.hidden = false;
  (element("rules").querySelector("button") ?? element("rules-title")).focus();
}

async function changeSettings(action, payload, announcement, close = false, ruleToAuthorise) {
  if (busy) return;
  showError();
  setBusy(true);
  let changed = false;
  try {
    if (ruleToAuthorise) {
      const rule = normaliseRule(ruleToAuthorise);
      // The permissions API must be called directly from the popup's user gesture.
      if (!await chrome.permissions.request({ origins: ruleOrigins(rule) })) {
        throw new Error("Allow site access in Chrome to use this rule.");
      }
    }
    settings = await request(action, payload);
    await render();
    element("announcement").textContent = announcement;
    changed = true;
  } catch (error) {
    showError(error.message);
  } finally {
    setBusy(false);
  }
  if (changed && close) closeEditor();
}

requestsInput.addEventListener("change", updateFields);
scopeInput.addEventListener("change", updateFields);
patternInput.addEventListener("input", updateFields);
nameInput.addEventListener("input", updateSensitivity);
valueInput.addEventListener("change", updateSensitivity);
sensitiveInput.addEventListener("change", updateSensitivity);
add.addEventListener("click", () => openEditor());
element("cancel").addEventListener("click", closeEditor);
deleteButton.addEventListener("click", () => changeSettings("delete", { id: editingId }, "Rule deleted.", true));
ruleSwitch.addEventListener("click", async () => {
  const enabled = ruleSwitch.getAttribute("aria-checked") !== "true";
  const rule = enabled ? settings.rules.find(({ id }) => id === editingId) : undefined;
  await changeSettings("toggle", { id: editingId, enabled }, enabled ? "Rule enabled." : "Rule disabled.", false, rule);
  if (document.activeElement === document.body) ruleSwitch.focus();
});
master.addEventListener("click", () => {
  const paused = !settings.paused;
  changeSettings("pause", { paused }, paused ? "Overrides paused." : "Overrides resumed.");
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const rule = {
    name: nameInput.value,
    value: valueInput.value,
    requests: requestsInput.value,
    scope: scopeInput.value,
    pattern: patternInput.value,
    types: typeInputs.filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.value),
    sensitive: sensitiveInput.checked,
    siteDomains: siteDomainsInput.value.split(/[\s,]+/).filter(Boolean),
    initiatorHosts: initiatorHostsInput.value.split(/[\s,]+/).filter(Boolean),
  };
  changeSettings("save", { id: editingId, rule }, "Rule saved.", true, rule);
});

try {
  settings = await request("get");
  await render();
  setBusy(false);
} catch (error) {
  list.setAttribute("aria-busy", "false");
  element("rule-count").textContent = "Rules unavailable";
  showError(error.message);
}
