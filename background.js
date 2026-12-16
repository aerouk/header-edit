import { compileRules, isSensitive, needsSiteDomains, ruleOrigins, validateRule } from "./rules.js";

const initialSettings = {
  schemaVersion: 2,
  paused: false,
  nextId: 1,
  rules: [],
};
const storage = chrome.storage.local;
const networkRules = chrome.declarativeNetRequest;
let queue = Promise.resolve();

function serialise(task) {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

async function applyRules(settings) {
  const addRules = compileRules(settings);
  const previous = await networkRules.getDynamicRules();
  await networkRules.updateDynamicRules({
    removeRuleIds: previous.map(({ id }) => id),
    addRules,
  });
}

async function finishUpdate(settings, pending) {
  // Record the intended change before touching Chrome's independently persisted
  // rules so an interrupted service worker can finish it on its next wake.
  await storage.set({ settings, pending });
  try {
    await applyRules(pending);
  } catch (error) {
    await storage.set({ settings, pending: null });
    throw error;
  }
  await storage.set({ settings: pending, pending: null });
  return pending;
}

function migrateSettings(settings) {
  if (settings.schemaVersion === initialSettings.schemaVersion) return settings;
  return {
    ...settings,
    schemaVersion: initialSettings.schemaVersion,
    rules: settings.rules.map((rule) => {
      const scope = rule.scope === "wildcard" && rule.pattern === "*" ? "any" : rule.scope;
      const oldDisabled = rule.requests === "none";
      const needsEditing = (isSensitive(rule) && scope !== "exact") || needsSiteDomains(scope, rule.pattern);
      return {
        ...rule,
        scope,
        pattern: scope === "any" ? "" : rule.pattern,
        requests: oldDisabled ? (rule.types.length ? "some" : "all") : rule.requests,
        enabled: !oldDisabled && !needsEditing && (rule.enabled ?? true),
        sensitive: false,
        siteDomains: [],
        initiatorHosts: [],
      };
    }),
  };
}

async function loadSettings() {
  const { settings = initialSettings, pending } = await storage.get(["settings", "pending"]);
  const current = migrateSettings(settings);
  if (pending) return finishUpdate(settings, migrateSettings(pending));
  return current === settings ? current : finishUpdate(settings, current);
}

async function requireAccess(rule) {
  const origins = ruleOrigins(rule);
  if (!await chrome.permissions.contains({ origins })) {
    throw new Error("Allow site access for this rule in Header Edit.");
  }
}

async function handle(message) {
  const settings = await loadSettings();
  if (message.action === "get") return settings;

  const next = structuredClone(settings);
  if (message.action === "pause") {
    next.paused = message.paused === true;
  } else {
    const index = next.rules.findIndex(({ id }) => id === message.id);
    if (message.id != null && index < 0) throw new Error("This rule no longer exists.");

    switch (message.action) {
      case "save": {
        const draft = await validateRule(message.rule, (options) => networkRules.isRegexSupported(options));
        await requireAccess(draft);
        if (index < 0) {
          next.rules.push({ ...draft, id: next.nextId++, enabled: true });
        } else {
          Object.assign(next.rules[index], draft);
        }
        break;
      }
      case "toggle": {
        if (index < 0) throw new Error("Choose a rule to toggle.");
        const rule = next.rules[index];
        if (message.enabled === true) {
          await validateRule(rule, (options) => networkRules.isRegexSupported(options));
          await requireAccess(rule);
        }
        rule.enabled = message.enabled === true;
        break;
      }
      case "delete":
        if (index < 0) throw new Error("Choose a rule to delete.");
        next.rules.splice(index, 1);
        break;
      default:
        throw new Error("Unknown action.");
    }
  }

  return finishUpdate(settings, next);
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  serialise(() => handle(message)).then(
    (settings) => respond({ settings }),
    (error) => respond({ error: error.message }),
  );
  return true;
});

chrome.runtime.onStartup.addListener(() => {
  serialise(loadSettings).catch(console.error);
});

chrome.runtime.onInstalled.addListener(() => {
  serialise(loadSettings).catch(console.error);
});
