// Reads only the text you selected, only when you click or press the shortcut.
// It never clicks, types or posts anything on the page.

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.create({ id: "humix", title: "Draft comments with Humix", contexts: ["selection"] });
  // First install: ask once for the Humix website address.
  if (reason === "install") chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "humix") send(info.selectionText || "", tab);
});

chrome.action.onClicked.addListener(async (tab) => {
  let text = "";
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => String(window.getSelection() || ""),
    });
    text = result?.result || "";
  } catch { /* Some pages (chrome://, web store) can't be read. */ }
  send(text, tab);
});

function platformFor(url = "") {
  if (/reddit\.com/.test(url)) return "Reddit";
  if (/facebook\.com/.test(url)) return "Facebook";
  return "LinkedIn";
}

async function send(text, sourceTab) {
  const { humixUrl } = await chrome.storage.sync.get("humixUrl");
  if (!humixUrl) { chrome.runtime.openOptionsPage(); return; }
  const base = humixUrl.replace(/\/+$/, "") + "/";
  const post = text.trim().slice(0, 16000);
  const target = post
    ? `${base}#${new URLSearchParams({ post, platform: platformFor(sourceTab?.url) })}`
    : base;

  // Reuse the Humix tab this extension opened before, if it's still open.
  const { humixTabId } = await chrome.storage.session.get("humixTabId");
  if (humixTabId) {
    try {
      const existing = await chrome.tabs.get(humixTabId);
      await chrome.tabs.update(existing.id, { url: target, active: true });
      await chrome.windows.update(existing.windowId, { focused: true });
      return;
    } catch { /* Tab was closed. Open a new one below. */ }
  }
  const created = await chrome.tabs.create({ url: target, index: (sourceTab?.index ?? 0) + 1 });
  await chrome.storage.session.set({ humixTabId: created.id });
}
