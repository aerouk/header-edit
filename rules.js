export const requestTypes = {
  main_frame: "Page navigation",
  sub_frame: "Iframe",
  xmlhttprequest: "Fetch / XHR",
  script: "Script",
  stylesheet: "Stylesheet",
  image: "Image",
  font: "Font",
  media: "Media",
  websocket: "WebSocket",
  webtransport: "WebTransport",
  ping: "Ping / beacon",
  csp_report: "CSP report",
  object: "Object",
  webbundle: "Web bundle",
  other: "Other",
};

export const scopes = {
  any: "Any host",
  exact: "Exact host",
  wildcard: "Wildcard",
  regex: "Hostname regex",
};

const hostnameCharacters = "abcdefghijklmnopqrstuvwxyz0123456789._-";
const hostnameCharacter = "[a-z0-9._-]";
const labelCharacter = "[a-z0-9_-]";
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function hostnameFromInput(pattern) {
  if (!/^(?:[\p{L}\p{M}\p{N}_.-]+|\[[\da-f:.]+\])$/iu.test(pattern)) {
    throw new Error("Enter a hostname, such as api.example.com or localhost.");
  }
  try {
    return new URL("http://" + pattern).hostname;
  } catch {
    throw new Error("Enter a valid hostname.");
  }
}

export function isSensitive(rule) {
  const credentialName = /(?:^|[-_.])(?:auth(?:orization|entication|token|key)?|cookies?|credentials?|tokens?|passwords?|passphrases?|secrets?|sessions?|api[-_.]?keys?|access[-_.]?keys?|private[-_.]?keys?|x?(?:csrf|xsrf)[-_.]?token)(?:$|[-_.])/i;
  return rule.sensitive === true || credentialName.test(rule.name.trim()) ||
    /^\s*(?:bearer|basic|digest|negotiate)\s+\S/i.test(rule.value);
}

export function needsSiteDomains(scope, pattern) {
  return scope === "regex" || (scope === "wildcard" && !wildcardBase(pattern));
}

function wildcardBase(pattern) {
  const labels = pattern.split(".");
  const lastWildcard = labels.findLastIndex((label) => label.includes("*"));
  const suffix = labels.slice(lastWildcard + 1);
  return suffix.length >= 2 && suffix.every((label) => /^[a-z0-9_-]+$/i.test(label))
    ? suffix.join(".").toLowerCase()
    : "";
}

function siteDomains(text) {
  return [...new Set(text.split(/[\s,]+/).filter(Boolean).map(hostnameFromInput))];
}

export function ruleOrigins(rule) {
  const scheme = isSensitive(rule) ? "https" : "*";
  let destinations;
  if (rule.scope === "exact") {
    destinations = [hostnameFromInput(rule.pattern)];
  } else if (rule.scope === "any") {
    destinations = ["*"];
  } else {
    const base = rule.scope === "wildcard" ? wildcardBase(rule.pattern) : "";
    destinations = base ? ["*." + base] : rule.siteDomains.map((domain) =>
      domain === "localhost" || /^(?:\d+\.){3}\d+$/.test(domain) ? domain : "*." + domain);
  }
  return [...new Set([...destinations, ...rule.initiatorHosts].map((host) => `${scheme}://${host}/*`))];
}

function wildcardHostname(pattern) {
  const labels = pattern.toLowerCase().split(".");
  if (!pattern.includes("*") || labels.some((label) => !/^[a-z0-9_*-]+$/.test(label))) {
    throw new Error("Enter a hostname with a wildcard, such as *.example.com.");
  }
  if (labels.length > 1 && labels[0] === "*") {
    return `(?:${labelCharacter}+\\.)+` + labels.slice(1).map(wildcardLabel).join("\\.");
  }
  return labels.map(wildcardLabel).join("\\.");
}

function wildcardLabel(label) {
  return label === "*" ? labelCharacter + "+" : label.replaceAll("*", labelCharacter + "*");
}

function restrictCharacterSet(token) {
  const matcher = new RegExp(`^(?:${token})$`, "i");
  const allowed = [...hostnameCharacters].filter((character) => matcher.test(character)).join("");
  if (!allowed) throw new Error("The regex contains a class that cannot match a hostname character.");
  return "[" + allowed.replace(".", "\\.") + "]";
}

function regexHostname(pattern) {
  // Chrome matches against the whole URL. Restrict every consuming token so the
  // user's expression cannot cross from the hostname into another URL component.
  const expression = pattern.replace(/^\^/, "").replace(/(?<!\\)\$$/, "");
  const tokens = /\[(?:\\.|[^\]\\])+\]|\\[dDsSwW.\-]|\(\?:|\{\d+(?:,\d*)?\}|[a-z0-9_().*+?|\-]/giy;
  let result = "";
  while (tokens.lastIndex < expression.length) {
    const token = tokens.exec(expression)?.[0];
    if (!token) {
      throw new Error("Use a hostname regex with literals, character classes, groups or quantifiers.");
    }
    if (token === ".") {
      result += hostnameCharacter;
    } else if (token.startsWith("[")) {
      if (!/^\[\^?(?:[a-z0-9_.\-]|\\[dDsSwW.\-])+\]$/i.test(token)) {
        throw new Error("Use hostname characters or ranges in character classes.");
      }
      try {
        result += restrictCharacterSet(token);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        throw new Error("The regex contains an invalid character range.");
      }
    } else if (/^\\[dDsSwW]$/.test(token)) {
      result += restrictCharacterSet(token);
    } else {
      result += token;
    }
  }
  if (!result) throw new Error("Enter a hostname regex.");
  return result;
}

export function ruleCondition(rule) {
  const resourceTypes = rule.requests === "some" ? rule.types : Object.keys(requestTypes);
  const condition = { resourceTypes };

  if (rule.scope === "any") return condition;
  if (needsSiteDomains(rule.scope, rule.pattern)) condition.requestDomains = rule.siteDomains;

  const hostname = {
    exact: (pattern) => escapeRegex(hostnameFromInput(pattern)),
    wildcard: wildcardHostname,
    regex: regexHostname,
  }[rule.scope](rule.pattern);

  const scheme = isSensitive(rule) ? "https" : "[a-z][a-z0-9+.-]*";
  condition.regexFilter = `^${scheme}://(?:[^/@?#]*@)?(?:${hostname})(?::[0-9]+)?(?:[/?#]|$)`;
  return condition;
}

export function normaliseRule(input) {
  const { name, value, scope, requests } = input;
  const header = name.trim();
  const pattern = scope === "any" ? "" : input.pattern.trim();
  const types = input.types.filter((type) => Object.hasOwn(requestTypes, type));

  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(header)) {
    throw new Error("Enter a valid HTTP header name, such as X-Environment.");
  }
  if (/[^\t\x20-\x7e\x80-\xff]/.test(value)) {
    throw new Error("Enter a valid header value without line breaks or control characters.");
  }
  if (!Object.hasOwn(scopes, scope) || !["all", "some"].includes(requests)) {
    throw new Error("Choose a valid request scope.");
  }
  if (requests === "some" && !types.length) {
    throw new Error("Select at least one request type.");
  }

  const sensitive = isSensitive(input);
  if (sensitive && scope !== "exact") {
    throw new Error("Choose an exact hostname for a sensitive header. It will be sent over HTTPS.");
  }
  if (scope === "wildcard" && pattern === "*") {
    throw new Error("Choose Any host to cover all sites.");
  }

  const domains = needsSiteDomains(scope, pattern) ? siteDomains(input.siteDomains.join(",")) : [];
  if (needsSiteDomains(scope, pattern) && (!domains.length || domains.some((domain) =>
    (domain !== "localhost" && !domain.includes(".")) || domain.startsWith("[")))) {
    throw new Error("Enter at least one site domain, such as example.com, for this pattern.");
  }
  const initiatorHosts = scope === "any" ? [] : siteDomains(input.initiatorHosts.join(","));
  const rule = { name: header, value, scope, pattern, requests, types, sensitive: input.sensitive === true, siteDomains: domains, initiatorHosts };
  const { regexFilter } = ruleCondition(rule);
  if (regexFilter) {
    try {
      new RegExp(regexFilter);
    } catch {
      throw new Error("Check the hostname pattern syntax.");
    }
  }
  return rule;
}

export async function validateRule(input, checkRegex) {
  const rule = normaliseRule(input);
  const { regexFilter } = ruleCondition(rule);
  if (regexFilter) {
    const support = await checkRegex({ regex: regexFilter, isCaseSensitive: false });
    if (!support.isSupported) {
      throw new Error(support.reason === "memoryLimitExceeded"
        ? "This hostname pattern is too complex for Chrome."
        : "Chrome could not read this hostname pattern. Check its syntax.");
    }
  }
  return rule;
}

export function compileRules(settings) {
  if (settings.paused) return [];

  return settings.rules.flatMap((rule, index) => {
    if (!rule.enabled || (isSensitive(rule) && rule.scope !== "exact") ||
        (needsSiteDomains(rule.scope, rule.pattern) && !rule.siteDomains.length)) return [];
    return [{
      id: rule.id,
      priority: index + 1,
      action: {
        type: "modifyHeaders",
        requestHeaders: [{ header: rule.name, operation: "set", value: rule.value }],
      },
      condition: ruleCondition(rule),
    }];
  });
}
