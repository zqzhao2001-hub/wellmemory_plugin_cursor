import {
  listRecords,
  countRecords,
  deleteRecord,
  clearAll,
  getRecord,
  addRecord,
  updateRecord,
} from '../lib/db.js';
import { fmtDate } from '../lib/util.js';
import { getSettings, setSettings, resetSettings, DEFAULT_SETTINGS } from '../lib/settings.js';
import { TRANSCRIBERS, transcribersFor } from '../lib/transcribers.js';

const state = {
  source: '',
  type: '',
  q: '',
  records: [],
  selectedId: null,
  enabledTranscribers: null,
};

const els = {
  search: document.getElementById('search'),
  sourceChips: document.getElementById('sourceChips'),
  typeChips: document.getElementById('typeChips'),
  list: document.getElementById('list'),
  detail: document.getElementById('detail'),
  countTitle: document.getElementById('countTitle'),
  countSub: document.getElementById('countSub'),
  exportJson: document.getElementById('exportJson'),
  exportMd: document.getElementById('exportMd'),
  clearAll: document.getElementById('clearAll'),
  openSettings: document.getElementById('openSettings'),
  settingsModal: document.getElementById('settingsModal'),
  settingsClose: document.getElementById('settingsClose'),
  settingsSave: document.getElementById('settingsSave'),
  settingsReset: document.getElementById('settingsReset'),
  sourceSwitches: document.getElementById('sourceSwitches'),
  ytTranscript: document.getElementById('ytTranscript'),
  biliSubtitle: document.getElementById('biliSubtitle'),
  dedupWindow: document.getElementById('dedupWindow'),
  minInterval: document.getElementById('minInterval'),
  redactSecrets: document.getElementById('redactSecrets'),
  transcriberSwitches: document.getElementById('transcriberSwitches'),
};

function escape(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

async function refresh() {
  const settings = await getSettings();
  state.enabledTranscribers = Array.isArray(settings.enabledTranscribers)
    ? settings.enabledTranscribers
    : null;
  const records = await listRecords({
    limit: 500,
    source: state.source || undefined,
    type: state.type || undefined,
    q: state.q || undefined,
  });
  const total = await countRecords();
  state.records = records;
  els.countTitle.textContent = labelFor(state);
  els.countSub.textContent = `${records.length} 条 · 库内共 ${total} 条`;
  renderList();
  if (state.selectedId) {
    const found = records.find((r) => r.id === state.selectedId);
    if (!found) {
      state.selectedId = null;
      renderEmptyDetail();
    } else {
      renderDetail(found);
    }
  }
}

function labelFor(s) {
  if (s.q) return `搜索：${s.q}`;
  const map = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', youtube: 'YouTube', bilibili: 'bilibili', xiaohongshu: '小红书', web: '网页' };
  if (s.source) return map[s.source] || s.source;
  if (s.type) return s.type;
  return '全部记录';
}

function renderList() {
  if (!state.records.length) {
    els.list.innerHTML = `<div class="empty-state" style="padding:30px;color:var(--muted);font-size:13px;text-align:center;">暂无数据</div>`;
    return;
  }
  els.list.innerHTML = state.records
    .map(
      (r) => `
      <div class="list-item ${r.id === state.selectedId ? 'active' : ''}" data-id="${r.id}">
        <div class="li-title">${escape(r.title || r.url)}</div>
        <div class="li-meta">
          <span class="tag">${escape(r.source)}</span>
          <span>${escape(r.type)}</span>
          <span>·</span>
          <span>${fmtDate(r.capturedAt)}</span>
        </div>
      </div>`
    )
    .join('');
  els.list.querySelectorAll('.list-item').forEach((node) => {
    node.addEventListener('click', async () => {
      const id = Number(node.getAttribute('data-id'));
      state.selectedId = id;
      const r = await getRecord(id);
      els.list.querySelectorAll('.list-item').forEach((n) => n.classList.remove('active'));
      node.classList.add('active');
      if (r) renderDetail(r);
    });
  });
}

function renderEmptyDetail() {
  els.detail.innerHTML = `<div class="empty-state"><div>选择左侧条目查看详情</div></div>`;
}

function renderDetail(r) {
  const meta = r.meta || {};
  const metaPills = Object.entries(meta)
    .filter(([, v]) => v !== '' && v !== undefined && v !== null && typeof v !== 'object')
    .map(([k, v]) => `<span class="tag">${escape(k)}: ${escape(String(v))}</span>`)
    .join(' ');

  const transcribeBlock = renderTranscribeBlock(r);

  els.detail.innerHTML = `
    <h2>${escape(r.title || '(无标题)')}</h2>
    <div class="meta-row">
      <span class="tag">${escape(r.source)}</span>
      <span class="tag">${escape(r.type)}</span>
      <span class="muted" style="margin:0">${fmtDate(r.capturedAt)}</span>
      ${metaPills}
    </div>
    <a href="${escape(r.url)}" target="_blank" class="link">${escape(r.url)}</a>
    <div class="actions" style="margin-top:14px;">
      <button id="copyBtn">复制全文</button>
      <button id="downloadMd">下载 Markdown</button>
      <button id="deleteBtn" class="danger">删除</button>
    </div>
    ${transcribeBlock}
    <pre class="content">${escape(r.content || '(无正文)')}</pre>
  `;
  document.getElementById('copyBtn').addEventListener('click', async () => {
    await navigator.clipboard.writeText(r.content || '');
  });
  document.getElementById('downloadMd').addEventListener('click', () => downloadOne(r));
  document.getElementById('deleteBtn').addEventListener('click', async () => {
    if (!confirm('确定要删除这条记录吗？')) return;
    await deleteRecord(r.id);
    state.selectedId = null;
    renderEmptyDetail();
    await refresh();
  });
  bindTranscribeBlock(r);
}

const VIDEO_LIKE = new Set(['youtube', 'bilibili', 'xiaohongshu']);

function hasTranscript(r) {
  if (r?.meta?.hasTranscript) return true;
  if (r?.meta?.transcriptSource === 'manual') return true;
  if (typeof r?.content === 'string' && /## (字幕|文稿)\n/.test(r.content)) return true;
  return false;
}

function renderTranscribeBlock(r) {
  if (!VIDEO_LIKE.has(r.source)) return '';

  if (hasTranscript(r)) {
    return `
      <div class="transcribe transcribe-done">
        <div class="trans-status">
          <span class="dot dot-ok"></span>
          <span>已获取文稿/字幕</span>
        </div>
        <div class="transcribe-row">
          <button class="paste-btn" id="reTranscribe">重新提取</button>
          <button class="paste-btn" id="togglePaste">手动粘贴</button>
        </div>
        <div id="manualPaste" class="transcribe-paste" hidden>
          <textarea id="pasteArea" placeholder="把第三方提取到的文稿粘贴到这里…"></textarea>
          <div class="paste-actions">
            <button id="pasteReplace" class="paste-btn">替换正文</button>
            <button id="pasteAppend" class="paste-btn">追加到正文</button>
            <button id="pasteSaveAs" class="paste-btn">作为新记录另存</button>
          </div>
        </div>
      </div>
    `;
  }

  const enabledIds = state.enabledTranscribers;
  const tools = transcribersFor(r.source, enabledIds);
  const recommended = tools.filter((t) => t.tier === 'recommended');
  const more = tools.filter((t) => t.tier !== 'recommended');

  const renderBtns = (list) =>
    list
      .map(
        (t) => `
        <button class="trans-btn" data-tid="${escape(t.id)}" title="${escape(t.desc)}">
          ${escape(t.name)}${t.needsLogin ? '<span class="badge">登录</span>' : ''}
        </button>`
      )
      .join('');

  return `
    <div class="transcribe">
      <div class="trans-status">
        <span class="dot dot-warn"></span>
        <span>暂无文稿，可一键自动提取或手动选择工具</span>
      </div>
      <button class="primary-btn" id="autoTranscribeBtn">一键提取文稿</button>
      <div class="transcribe-row-label">或选择手动工具：</div>
      <div class="transcribe-row">${renderBtns(recommended)}</div>
      ${
        more.length
          ? `<details class="transcribe-more"><summary>更多工具</summary>
              <div class="transcribe-row">${renderBtns(more)}</div>
            </details>`
          : ''
      }
      <div class="transcribe-paste">
        <textarea id="pasteArea" placeholder="或把第三方提取到的文稿粘贴到这里…"></textarea>
        <div class="paste-actions">
          <button id="pasteReplace" class="paste-btn">替换正文</button>
          <button id="pasteAppend" class="paste-btn">追加到正文</button>
          <button id="pasteSaveAs" class="paste-btn">作为新记录另存</button>
        </div>
      </div>
    </div>
  `;
}

function bindTranscribeBlock(r) {
  const root = els.detail.querySelector('.transcribe');
  if (!root) return;

  // 已有文稿状态：手动粘贴折叠
  const togglePaste = document.getElementById('togglePaste');
  if (togglePaste) {
    togglePaste.addEventListener('click', () => {
      const panel = document.getElementById('manualPaste');
      if (panel) panel.hidden = !panel.hidden;
    });
  }
  const reTranscribe = document.getElementById('reTranscribe');
  if (reTranscribe) {
    reTranscribe.addEventListener('click', () => startAutoTranscribe(r));
  }

  // 一键自动提取
  const autoBtn = document.getElementById('autoTranscribeBtn');
  if (autoBtn) {
    autoBtn.addEventListener('click', () => {
      if (autoBtn.dataset.mode === 'stop') {
        stopWhisper();
      } else {
        startAutoTranscribe(r);
      }
    });
  }

  // 跳转按钮
  root.querySelectorAll('.trans-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-tid');
      const tool = TRANSCRIBERS.find((t) => t.id === id);
      if (!tool) return;
      try { await navigator.clipboard.writeText(r.url || ''); } catch (e) {}
      const target = tool.buildUrl(r.url || '');
      window.open(target, '_blank', 'noopener,noreferrer');
      flashTip(btn, tool.autofill ? '已打开' : '已复制 URL');
    });
  });

  // 粘贴回填
  const pasteArea = document.getElementById('pasteArea');
  if (!pasteArea) return;
  const onPaste = async (mode) => {
    const text = (pasteArea.value || '').trim();
    if (!text) {
      flashTip(document.getElementById(`paste${cap(mode)}`), '请先粘贴文稿');
      return;
    }
    if (mode === 'Replace') {
      const next = await updateRecord(r.id, {
        content: text,
        meta: { ...(r.meta || {}), transcriptSource: 'manual', hasTranscript: true },
      });
      flashTip(document.getElementById('pasteReplace'), '已替换');
      renderDetail(next);
      await refresh();
    } else if (mode === 'Append') {
      const merged = (r.content || '').trim() + '\n\n## 文稿\n\n' + text;
      const next = await updateRecord(r.id, {
        content: merged,
        meta: { ...(r.meta || {}), transcriptSource: 'manual', hasTranscript: true },
      });
      flashTip(document.getElementById('pasteAppend'), '已追加');
      renderDetail(next);
      await refresh();
    } else if (mode === 'SaveAs') {
      const id = await addRecord({
        source: r.source,
        type: 'transcript',
        url: r.url,
        title: `${r.title || ''} · 文稿`,
        content: text,
        meta: { transcriptSource: 'manual', linkedRecordId: r.id },
        capturedAt: Date.now(),
      });
      flashTip(document.getElementById('pasteSaveAs'), '已另存');
      state.selectedId = id;
      const fresh = await getRecord(id);
      renderDetail(fresh);
      await refresh();
    }
  };
  document.getElementById('pasteReplace').addEventListener('click', () => onPaste('Replace'));
  document.getElementById('pasteAppend').addEventListener('click', () => onPaste('Append'));
  document.getElementById('pasteSaveAs').addEventListener('click', () => onPaste('SaveAs'));
}

async function startAutoTranscribe(r) {
  const autoBtn = document.getElementById('autoTranscribeBtn');
  if (autoBtn) {
    autoBtn.disabled = true;
    autoBtn.textContent = '准备中…';
  }
  showProgress('请保持视频标签页在播放中…');

  const listener = async (msg) => {
    if (msg?.type !== 'WHISPER_BROADCAST') return;
    if (msg.recordId && msg.recordId !== r.id) return;
    if (msg.kind === 'status') {
      showProgress(msg.msg);
    } else if (msg.kind === 'segment') {
      showProgress(`已转写：${msg.text.slice(0, 50)}…`);
      // 重新渲染当前 record
      const fresh = await getRecord(r.id);
      if (fresh) {
        // 局部刷新正文，避免抖动
        const pre = els.detail.querySelector('pre.content');
        if (pre) pre.textContent = fresh.content || '(无正文)';
      }
    } else if (msg.kind === 'done') {
      showProgress('已停止');
      chrome.runtime.onMessage.removeListener(listener);
      const fresh = await getRecord(r.id);
      renderDetail(fresh);
      await refresh();
    }
  };
  chrome.runtime.onMessage.addListener(listener);

  try {
    const res = await chrome.runtime.sendMessage({ type: 'WHISPER_START', recordId: r.id });
    if (!res?.ok) {
      chrome.runtime.onMessage.removeListener(listener);
      showProgress(res?.error || '启动失败');
      if (autoBtn) {
        autoBtn.disabled = false;
        autoBtn.textContent = '一键提取文稿';
      }
      return;
    }
    if (autoBtn) {
      autoBtn.textContent = '停止转写';
      autoBtn.disabled = false;
      autoBtn.dataset.mode = 'stop';
    }
    showProgress(`运行中（${res.lang === 'zh' ? '中文' : '英文'} · ${res.model}）`);
  } catch (e) {
    chrome.runtime.onMessage.removeListener(listener);
    showProgress('启动失败：' + (e.message || e));
    if (autoBtn) {
      autoBtn.disabled = false;
      autoBtn.textContent = '一键提取文稿';
    }
  }
}

async function stopWhisper() {
  await chrome.runtime.sendMessage({ type: 'WHISPER_STOP_REQUEST' });
}

function showProgress(text) {
  let bar = document.getElementById('autoProgress');
  if (!bar) {
    const root = els.detail.querySelector('.transcribe');
    if (!root) return;
    bar = document.createElement('div');
    bar.id = 'autoProgress';
    bar.className = 'auto-progress';
    bar.innerHTML = `<span class="dot dot-busy"></span><span id="autoProgressText"></span>`;
    root.appendChild(bar);
  }
  const t = document.getElementById('autoProgressText');
  if (t) t.textContent = text;
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function flashTip(node, text) {
  if (!node) return;
  const old = node.textContent;
  node.dataset.flashing = '1';
  node.textContent = text;
  setTimeout(() => {
    if (node.dataset.flashing === '1') {
      node.innerHTML = old;
      node.dataset.flashing = '';
    }
  }, 1200);
}

function chipHandler(container, key) {
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    container.querySelectorAll('.chip').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state[key] = btn.getAttribute('data-value') || '';
    refresh();
  });
}
chipHandler(els.sourceChips, 'source');
chipHandler(els.typeChips, 'type');

let searchTimer;
els.search.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = e.target.value || '';
    refresh();
  }, 200);
});

els.exportJson.addEventListener('click', async () => {
  const all = await listRecords({ limit: 100000 });
  const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
  download(URL.createObjectURL(blob), `wellmemory-${ts()}.json`);
});

els.exportMd.addEventListener('click', async () => {
  const all = await listRecords({ limit: 100000 });
  const md = all
    .map(
      (r) =>
        `# ${r.title || '(无标题)'}\n\n` +
        `- 来源: ${r.source}\n- 类型: ${r.type}\n- URL: ${r.url}\n- 时间: ${fmtDate(r.capturedAt)}\n\n` +
        (r.content || '')
    )
    .join('\n\n---\n\n');
  const blob = new Blob([md], { type: 'text/markdown' });
  download(URL.createObjectURL(blob), `wellmemory-${ts()}.md`);
});

els.clearAll.addEventListener('click', async () => {
  if (!confirm('确定要清空全部记录吗？此操作不可撤销。')) return;
  await clearAll();
  state.selectedId = null;
  renderEmptyDetail();
  await refresh();
});

function downloadOne(r) {
  const md =
    `# ${r.title || '(无标题)'}\n\n` +
    `- 来源: ${r.source}\n- 类型: ${r.type}\n- URL: ${r.url}\n- 时间: ${fmtDate(r.capturedAt)}\n\n` +
    (r.content || '');
  const blob = new Blob([md], { type: 'text/markdown' });
  const safeTitle = (r.title || 'record').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  download(URL.createObjectURL(blob), `${safeTitle}.md`);
}

function download(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function ts() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

const SOURCE_LABELS = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  youtube: 'YouTube',
  bilibili: 'bilibili',
  xiaohongshu: '小红书',
  web: '通用网页',
};

function renderSourceSwitches(settings) {
  els.sourceSwitches.innerHTML = Object.keys(SOURCE_LABELS)
    .map(
      (k) => `
      <label class="switch">
        <input type="checkbox" data-source="${k}" ${settings.sources[k] !== false ? 'checked' : ''}/>
        <span>${SOURCE_LABELS[k]}</span>
      </label>`
    )
    .join('');
}

function fillSettingsForm(s) {
  renderSourceSwitches(s);
  renderTranscriberSwitches(s);
  els.ytTranscript.checked = !!s.fetchYoutubeTranscript;
  els.biliSubtitle.checked = !!s.fetchBilibiliSubtitle;
  els.dedupWindow.value = s.dedupWindowSec ?? DEFAULT_SETTINGS.dedupWindowSec;
  els.minInterval.value = s.minIntervalSec ?? DEFAULT_SETTINGS.minIntervalSec;
  els.redactSecrets.checked = !!s.redactSecrets;
}

function renderTranscriberSwitches(s) {
  const enabledIds = Array.isArray(s.enabledTranscribers) ? s.enabledTranscribers : null;
  const isOn = (id) => (enabledIds ? enabledIds.includes(id) : true);
  els.transcriberSwitches.innerHTML = TRANSCRIBERS.map(
    (t) => `
      <label class="switch" title="${escape(t.desc)}">
        <input type="checkbox" data-tid="${escape(t.id)}" ${isOn(t.id) ? 'checked' : ''}/>
        <span>${escape(t.name)}</span>
      </label>`
  ).join('');
}

function readEnabledTranscribers() {
  const checked = [];
  let allOn = true;
  els.transcriberSwitches.querySelectorAll('input[data-tid]').forEach((cb) => {
    if (cb.checked) checked.push(cb.getAttribute('data-tid'));
    else allOn = false;
  });
  return allOn ? null : checked;
}

function readSettingsForm() {
  const sources = {};
  els.sourceSwitches.querySelectorAll('input[data-source]').forEach((cb) => {
    sources[cb.getAttribute('data-source')] = cb.checked;
  });
  return {
    sources,
    fetchYoutubeTranscript: els.ytTranscript.checked,
    fetchBilibiliSubtitle: els.biliSubtitle.checked,
    dedupWindowSec: clampInt(els.dedupWindow.value, 0, 3600, DEFAULT_SETTINGS.dedupWindowSec),
    minIntervalSec: clampInt(els.minInterval.value, 0, 600, DEFAULT_SETTINGS.minIntervalSec),
    redactSecrets: els.redactSecrets.checked,
    enabledTranscribers: readEnabledTranscribers(),
  };
}

function clampInt(v, min, max, fallback) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

async function openSettings() {
  const s = await getSettings();
  fillSettingsForm(s);
  els.settingsModal.hidden = false;
}

function closeSettings() { els.settingsModal.hidden = true; }

els.openSettings.addEventListener('click', openSettings);
els.settingsClose.addEventListener('click', closeSettings);
els.settingsModal.addEventListener('click', (e) => {
  if (e.target === els.settingsModal) closeSettings();
});
els.settingsSave.addEventListener('click', async () => {
  await setSettings(readSettingsForm());
  closeSettings();
});
els.settingsReset.addEventListener('click', async () => {
  const s = await resetSettings();
  fillSettingsForm(s);
});

refresh();
