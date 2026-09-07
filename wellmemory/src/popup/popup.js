import { listRecords } from '../lib/db.js';
import { detectSource, fmtDate } from '../lib/util.js';
import { getSettings } from '../lib/settings.js';
import { transcribersFor, TRANSCRIBERS } from '../lib/transcribers.js';

const els = {
  host: document.getElementById('currentHost'),
  source: document.getElementById('sourceTag'),
  type: document.getElementById('typeTag'),
  capture: document.getElementById('captureBtn'),
  captureLabel: document.getElementById('captureLabel'),
  recent: document.getElementById('recentList'),
  open: document.getElementById('openDashboard'),
  viewAll: document.getElementById('viewAll'),
  transRow: document.getElementById('transcribeRow'),
  transBtns: document.getElementById('transcribeBtns'),
};

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function refreshHeader() {
  const tab = await getActiveTab();
  if (!tab) return;
  try {
    const u = new URL(tab.url || '');
    els.host.textContent = u.hostname || tab.url || '';
  } catch (e) {
    els.host.textContent = tab.url || '';
  }
  const meta = detectSource(tab.url);
  els.source.textContent = meta.source;
  els.type.textContent = meta.type;
  await refreshTranscribers(tab, meta);
}

const VIDEO_LIKE = new Set(['youtube', 'bilibili', 'xiaohongshu']);

async function refreshTranscribers(tab, meta) {
  if (!VIDEO_LIKE.has(meta.source)) {
    els.transRow.hidden = true;
    return;
  }
  const settings = await getSettings();
  const enabled = Array.isArray(settings.enabledTranscribers) ? settings.enabledTranscribers : null;
  const tools = transcribersFor(meta.source, enabled).filter((t) => t.tier === 'recommended').slice(0, 4);
  if (!tools.length) { els.transRow.hidden = true; return; }
  els.transRow.hidden = false;
  els.transBtns.innerHTML = tools
    .map((t) => `<button class="popup-trans-btn" data-tid="${escape(t.id)}" title="${escape(t.desc)}">${escape(t.name)}</button>`)
    .join('');
  els.transBtns.querySelectorAll('.popup-trans-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tool = TRANSCRIBERS.find((t) => t.id === btn.getAttribute('data-tid'));
      if (!tool) return;
      try { await navigator.clipboard.writeText(tab.url || ''); } catch (e) {}
      chrome.tabs.create({ url: tool.buildUrl(tab.url || '') });
    });
  });
}

async function refreshRecent() {
  const records = await listRecords({ limit: 6 });
  if (!records.length) {
    els.recent.innerHTML = `<div class="empty">还没有记录，先抓取一页试试。</div>`;
    return;
  }
  els.recent.innerHTML = records
    .map(
      (r) => `
      <div class="recent-item" data-url="${escape(r.url)}">
        <div class="ri-title">${escape(r.title || r.url)}</div>
        <div class="ri-meta">
          <span class="tag">${escape(r.source)}</span>
          <span>${fmtDate(r.capturedAt)}</span>
        </div>
      </div>`
    )
    .join('');
  els.recent.querySelectorAll('.recent-item').forEach((node) => {
    node.addEventListener('click', () => {
      const url = node.getAttribute('data-url');
      if (url) chrome.tabs.create({ url });
    });
  });
}

function escape(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

els.capture.addEventListener('click', async () => {
  els.capture.disabled = true;
  els.captureLabel.textContent = '抓取中…';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'CAPTURE_ACTIVE_TAB' });
    if (res?.ok) {
      els.captureLabel.textContent = '已保存 ✓';
      await refreshRecent();
    } else {
      els.captureLabel.textContent = '失败：' + (res?.error || 'unknown');
    }
  } catch (e) {
    els.captureLabel.textContent = '失败：' + e.message;
  }
  setTimeout(() => {
    els.captureLabel.textContent = '抓取此页';
    els.capture.disabled = false;
  }, 1200);
});

els.open.addEventListener('click', () => chrome.runtime.openOptionsPage());
els.viewAll.addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

refreshHeader();
refreshRecent();
