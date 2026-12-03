const input = document.getElementById("url");
chrome.storage.sync.get("humixUrl").then(({ humixUrl }) => { input.value = humixUrl || ""; });
document.getElementById("save").addEventListener("click", async () => {
  const value = input.value.trim();
  if (!/^https?:\/\//.test(value)) { input.focus(); return; }
  await chrome.storage.sync.set({ humixUrl: value });
  document.getElementById("status").textContent = "Saved";
});
