const DEFAULT_SERVER_URL = "http://127.0.0.1:5000";

let serverUrl = DEFAULT_SERVER_URL;
let currentFilter = "all";
let scenes = [];

const sceneListEl = document.getElementById("sceneList");
const progressTextEl = document.getElementById("progressText");
const settingsBoxEl = document.getElementById("settingsBox");
const serverUrlInputEl = document.getElementById("serverUrlInput");

function loadStoredUrl() {
  return new Promise((resolve) => {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(["serverUrl"], (result) => {
        if (result && result.serverUrl) {
          serverUrl = result.serverUrl.replace(/\/+$/, "");
        }
        serverUrlInputEl.value = serverUrl;
        resolve(serverUrl);
      });
    } else {
      resolve(serverUrl);
    }
  });
}

function saveStoredUrl(url) {
  const cleaned = url.trim().replace(/\/+$/, "") || DEFAULT_SERVER_URL;
  serverUrl = cleaned;
  serverUrlInputEl.value = cleaned;
  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    chrome.storage.local.set({ serverUrl: cleaned });
  }
}

async function fetchQueue() {
  try {
    const res = await fetch(`${serverUrl}/api/state`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    scenes = data.scenes || [];
    renderScenes();
  } catch (err) {
    sceneListEl.innerHTML = `
      <div class="empty-state">
        <div style="font-weight:700;color:#f8fafc;margin-bottom:6px;">Cannot reach local dashboard</div>
        <div>Make sure <code>python app.py</code> is running at <code>${escapeHtml(serverUrl)}</code>, then click Refresh.</div>
      </div>
    `;
  }
}

function copyPrompt(text, btn) {
  const showCopied = () => {
    const original = btn.textContent;
    btn.textContent = "Copied!";
    btn.classList.add("copied");
    setTimeout(() => {
      btn.textContent = original;
      btn.classList.remove("copied");
    }, 1500);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(showCopied).catch(() => fallbackCopy(text, showCopied));
  } else {
    fallbackCopy(text, showCopied);
  }
}

function fallbackCopy(text, cb) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
  cb();
}

async function toggleStatus(sceneId) {
  try {
    const res = await fetch(`${serverUrl}/api/scenes/${encodeURIComponent(sceneId)}/toggle`, {
      method: "POST",
    });
    if (res.ok) {
      const data = await res.json();
      scenes = data.scenes || [];
      renderScenes();
    }
  } catch (err) {
    console.error("Toggle failed:", err);
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderScenes() {
  const doneCount = scenes.filter((s) => s.status === "done").length;
  progressTextEl.textContent = `${doneCount} / ${scenes.length} Done`;

  const firstPending = scenes.find((s) => s.status !== "done");
  const activeId = firstPending ? firstPending.id : null;

  const visible = scenes.filter((s) => {
    if (currentFilter === "pending") return s.status !== "done";
    return true;
  });

  sceneListEl.innerHTML = "";
  if (visible.length === 0) {
    sceneListEl.innerHTML = `
      <div class="empty-state">
        ${scenes.length === 0 ? "Queue is empty. Paste prompts in your local web dashboard." : "All scenes are marked Done."}
      </div>
    `;
    return;
  }

  for (const scene of visible) {
    const isActive = scene.id === activeId;
    const isDone = scene.status === "done";
    const card = document.createElement("div");
    card.className = `card ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}`;

    const openAnchor = scene.toolUrl
      ? `<a class="open-link" href="${escapeHtml(scene.toolUrl)}" target="_blank" rel="noopener noreferrer">Open ${escapeHtml(scene.matchedToolName || scene.tool)}</a>`
      : "";

    card.innerHTML = `
      <div class="card-head">
        <div>
          <span class="ts">${escapeHtml(scene.timestamp)}</span>
          ${isActive ? '<span class="active-label">Next Active</span>' : ""}
        </div>
        ${openAnchor}
      </div>
      <div class="tool-row">
        <span class="tool-name">${escapeHtml(scene.tool)}</span>
        <span>${isDone ? "Completed" : "Ready"}</span>
      </div>
      <div class="prompt-text">${escapeHtml(scene.prompt)}</div>
      <div class="btn-row">
        <button class="copy-btn">Copy Prompt</button>
        <button class="done-btn ${isDone ? "is-done" : ""}">${isDone ? "Done" : "Mark Done"}</button>
      </div>
    `;

    card.querySelector(".copy-btn").addEventListener("click", (e) => copyPrompt(scene.prompt, e.currentTarget));
    card.querySelector(".done-btn").addEventListener("click", () => toggleStatus(scene.id));
    sceneListEl.appendChild(card);
  }
}

document.querySelectorAll(".filter-btn[data-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn[data-filter]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentFilter = btn.dataset.filter;
    renderScenes();
  });
});

document.getElementById("refreshBtn").addEventListener("click", fetchQueue);
document.getElementById("settingsToggle").addEventListener("click", () => {
  settingsBoxEl.classList.toggle("open");
});
document.getElementById("saveServerBtn").addEventListener("click", () => {
  saveStoredUrl(serverUrlInputEl.value);
  settingsBoxEl.classList.remove("open");
  fetchQueue();
});

loadStoredUrl().then(() => {
  fetchQueue();
  setInterval(fetchQueue, 2000);
});
