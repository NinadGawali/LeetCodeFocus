const DEFAULT_ALLOWLIST = [
  "leetcode.com",
  "cppreference.com",
  "docs.oracle.com",
  "developer.mozilla.org"
];
const form = document.querySelector("#settings");
const allowlistInput = document.querySelector("#allowlist");
const minutesInput = document.querySelector("#default-minutes");
const messageElement = document.querySelector("#message");
const counterElement = document.querySelector("#counter");

function cleanDomain(value) {
  let domain = value.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^\*\./, "");
  if (!domain || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(domain)) {
    throw new Error(`Invalid domain: ${value}`);
  }
  return domain;
}

async function loadSettings() {
  try {
    const stored = await chrome.storage.local.get(["allowlist", "defaultMinutes", "blockedCount"]);
    const allowlist = Array.isArray(stored.allowlist) ? stored.allowlist : DEFAULT_ALLOWLIST;
    allowlistInput.value = allowlist.join("\n");
    minutesInput.value = String(Number.isInteger(stored.defaultMinutes) ? stored.defaultMinutes : 45);
    counterElement.textContent = String(Number.isInteger(stored.blockedCount) ? stored.blockedCount : 0);
  } catch (error) {
    messageElement.textContent = error.message || "Could not load settings.";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  messageElement.textContent = "";
  try {
    const domains = [...new Set(
      allowlistInput.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map(cleanDomain)
    )];
    const defaultMinutes = Number(minutesInput.value);
    if (!Number.isInteger(defaultMinutes) || defaultMinutes < 1 || defaultMinutes > 1440) {
      throw new Error("Default duration must be a whole number from 1 to 1440.");
    }
    if (!domains.includes("leetcode.com")) {
      throw new Error("Keep leetcode.com in the allowlist so the locked tab remains valid.");
    }
    await chrome.storage.local.set({ allowlist: domains, defaultMinutes });
    messageElement.textContent = "Settings saved.";
  } catch (error) {
    messageElement.textContent = error.message || "Could not save settings.";
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.blockedCount) {
    counterElement.textContent = String(changes.blockedCount.newValue || 0);
  }
});

void loadSettings();
