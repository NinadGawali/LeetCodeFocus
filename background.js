importScripts("domains.js");

const FOCUS_ALARM = "leetcode-focus-end";
const RULE_ID_BASE = 1000;
const DEFAULT_ALLOWLIST = [
  "leetcode.com",
  "cppreference.com",
  "docs.oracle.com",
  "developer.mozilla.org"
];
let blockedCountQueue = Promise.resolve();

async function getState() {
  const stored = await chrome.storage.local.get([
    "focus",
    "lockedTabId",
    "lockedUrl",
    "lockUntil",
    "allowlist",
    "defaultMinutes",
    "blockedCount"
  ]);
  return {
    focus: stored.focus === true,
    lockedTabId: Number.isInteger(stored.lockedTabId) ? stored.lockedTabId : null,
    lockedUrl: typeof stored.lockedUrl === "string" ? stored.lockedUrl : "",
    lockUntil: Number.isFinite(stored.lockUntil) ? stored.lockUntil : 0,
    allowlist: Array.isArray(stored.allowlist) ? stored.allowlist : DEFAULT_ALLOWLIST,
    defaultMinutes: Number.isInteger(stored.defaultMinutes) ? stored.defaultMinutes : 45,
    blockedCount: Number.isInteger(stored.blockedCount) ? stored.blockedCount : 0
  };
}

function isLeetCodeUrl(value) {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname === "leetcode.com" || hostname.endsWith(".leetcode.com");
  } catch {
    return false;
  }
}

function isBlockedPage(value) {
  return value === chrome.runtime.getURL("blocked.html") ||
    value.startsWith(chrome.runtime.getURL("blocked.html") + "?");
}

function isAiUrl(value) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return AI_DOMAINS.some(({ host, path }) => {
      if (hostname !== host && !hostname.endsWith(`.${host}`)) return false;
      return !path || url.pathname === path || url.pathname.startsWith(`${path}/`);
    });
  } catch {
    return false;
  }
}

function isAllowedUrl(value, allowlist) {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return allowlist.some((domain) =>
      hostname === domain || hostname.endsWith(`.${domain}`)
    );
  } catch {
    return false;
  }
}

function makeRules() {
  return AI_DOMAINS.map((entry, index) => ({
    id: RULE_ID_BASE + index,
    priority: 1,
    action: {
      type: "redirect",
      redirect: { extensionPath: "/blocked.html" }
    },
    condition: {
      resourceTypes: ["main_frame"],
      ...(entry.path
        ? { urlFilter: `||${entry.host}${entry.path}^` }
        : { requestDomains: [entry.host] })
    }
  }));
}

async function updateBlockingRules(enabled) {
  const currentRules = await chrome.declarativeNetRequest.getDynamicRules();
  const ownedIds = currentRules
    .filter((rule) => rule.id >= RULE_ID_BASE && rule.id < RULE_ID_BASE + AI_DOMAINS.length)
    .map((rule) => rule.id);
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: ownedIds,
    addRules: enabled ? makeRules() : []
  });
}

async function activateLockedTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.update(tabId, { active: true });
  } catch (error) {
    console.warn("Could not activate the locked LeetCode tab:", error);
  }
}

async function endSession() {
  await chrome.storage.local.set({
    focus: false,
    lockedTabId: null,
    lockedUrl: "",
    lockUntil: 0
  });
  await chrome.alarms.clear(FOCUS_ALARM);
  await updateBlockingRules(false);
}

async function enforceExpiry() {
  const state = await getState();
  if (!state.focus) {
    await updateBlockingRules(false);
    return;
  }
  if (state.lockUntil <= Date.now()) {
    await endSession();
    return;
  }
  try {
    await chrome.tabs.get(state.lockedTabId);
  } catch {
    await endSession();
    return;
  }
  await chrome.alarms.create(FOCUS_ALARM, { when: state.lockUntil });
  await updateBlockingRules(true);
}

async function redirectExistingAiTabs() {
  const tabs = await chrome.tabs.query({});
  const blockedUrl = chrome.runtime.getURL("blocked.html");
  const results = await Promise.allSettled(tabs
    .filter((tab) => tab.id !== undefined && tab.url && isAiUrl(tab.url))
    .map((tab) => chrome.tabs.update(tab.id, { url: blockedUrl })));
  for (const result of results) {
    if (result.status === "rejected") {
      console.warn("Could not redirect an already-open AI tab:", result.reason);
    }
  }
}

async function startSession(minutes) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    throw new Error("Choose a whole number of minutes from 1 to 1440.");
  }
  const current = await getState();
  if (current.focus && current.lockUntil > Date.now()) {
    throw new Error("A focus session is already running.");
  }
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!activeTab || activeTab.id === undefined || !activeTab.url || !isLeetCodeUrl(activeTab.url)) {
    throw new Error("Open a LeetCode problem tab before starting focus.");
  }

  const lockUntil = Date.now() + minutes * 60 * 1000;
  await chrome.storage.local.set({
    focus: true,
    lockedTabId: activeTab.id,
    lockedUrl: activeTab.url,
    lockUntil
  });
  try {
    await updateBlockingRules(true);
    await chrome.alarms.create(FOCUS_ALARM, { when: lockUntil });
    await redirectExistingAiTabs();
  } catch (error) {
    await endSession();
    throw error;
  }
  return getState();
}

async function stopSession() {
  const state = await getState();
  if (!state.focus) return { stopped: true };
  const remaining = state.lockUntil - Date.now();
  if (remaining > 0) {
    return { stopped: false, remaining };
  }
  await endSession();
  return { stopped: true };
}

async function incrementBlockedCount() {
  blockedCountQueue = blockedCountQueue.catch(() => {}).then(async () => {
    const { blockedCount = 0 } = await chrome.storage.local.get("blockedCount");
    await chrome.storage.local.set({ blockedCount: blockedCount + 1 });
  });
  try {
    await blockedCountQueue;
  } catch (error) {
    console.error("Could not update the blocked-site counter:", error);
  }
}

async function handleTabUpdate(tabId, changeInfo, tab) {
  if (!changeInfo.url || !tab.url) return;
  const state = await getState();
  if (!state.focus) return;

  if (isBlockedPage(changeInfo.url)) {
    await incrementBlockedCount();
    if (tabId === state.lockedTabId && state.lockedUrl) {
      await chrome.tabs.update(tabId, { url: state.lockedUrl });
    }
    return;
  }
  if (tabId === state.lockedTabId) {
    if (!isLeetCodeUrl(changeInfo.url)) {
      if (state.lockedUrl) await chrome.tabs.update(tabId, { url: state.lockedUrl });
      else await activateLockedTab(tabId);
    } else {
      await chrome.storage.local.set({ lockedUrl: changeInfo.url });
    }
    return;
  }
  if (isAiUrl(changeInfo.url)) return;
  if (!isAllowedUrl(changeInfo.url, state.allowlist)) {
    try {
      await chrome.tabs.remove(tabId);
    } catch (error) {
      console.warn("Could not close a non-allowlisted tab:", error);
    }
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    const stored = await chrome.storage.local.get([
      "focus", "allowlist", "defaultMinutes", "blockedCount"
    ]);
    await chrome.storage.local.set({
      focus: stored.focus === true,
      allowlist: Array.isArray(stored.allowlist) ? stored.allowlist : DEFAULT_ALLOWLIST,
      defaultMinutes: Number.isInteger(stored.defaultMinutes) ? stored.defaultMinutes : 45,
      blockedCount: Number.isInteger(stored.blockedCount) ? stored.blockedCount : 0
    });
    await enforceExpiry();
  })().catch((error) => console.error("Could not initialize LeetCode Focus:", error));
});

chrome.runtime.onStartup.addListener(() => {
  void enforceExpiry().catch((error) => console.error("Could not restore the focus session:", error));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== FOCUS_ALARM) return;
  void enforceExpiry().catch((error) => console.error("Could not end the focus session:", error));
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  void (async () => {
    const state = await getState();
    if (state.focus && state.lockUntil > Date.now() && tabId !== state.lockedTabId) {
      await activateLockedTab(state.lockedTabId);
    }
  })().catch((error) => console.error("Could not enforce the locked tab:", error));
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  void (async () => {
    const state = await getState();
    if (!state.focus || state.lockUntil <= Date.now()) return;
    const lockedTab = await chrome.tabs.get(state.lockedTabId);
    if (lockedTab.windowId !== windowId) await activateLockedTab(state.lockedTabId);
  })().catch((error) => console.error("Could not restore the locked window:", error));
});

chrome.tabs.onCreated.addListener((tab) => {
  void (async () => {
    const state = await getState();
    if (!state.focus || tab.id === undefined || tab.id === state.lockedTabId) return;
    if (!tab.url || tab.url === "about:blank" || tab.url.startsWith("chrome://")) return;
    if (isAiUrl(tab.url) || isBlockedPage(tab.url) || isAllowedUrl(tab.url, state.allowlist)) return;
    await chrome.tabs.remove(tab.id);
  })().catch((error) => console.error("Could not handle a new tab:", error));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  void handleTabUpdate(tabId, changeInfo, tab)
    .catch((error) => console.error("Could not handle tab navigation:", error));
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    const state = await getState();
    if (state.focus && state.lockedTabId === tabId) await endSession();
  })().catch((error) => console.error("Could not end the session after tab closure:", error));
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  void (async () => {
    if (message?.type === "getState") return getState();
    if (message?.type === "start") return startSession(message.minutes);
    if (message?.type === "stop") return stopSession();
    if (message?.type === "returnToLockedTab") {
      const state = await getState();
      if (!state.focus || state.lockUntil <= Date.now()) {
        return { error: "There is no active focus session." };
      }
      await activateLockedTab(state.lockedTabId);
      return { ok: true };
    }
    return { error: "Unknown request." };
  })().then(sendResponse).catch((error) => {
    console.error("Extension request failed:", error);
    sendResponse({ error: error.message || "The request failed." });
  });
  return true;
});

void enforceExpiry().catch((error) => console.error("Could not reconcile focus state:", error));
