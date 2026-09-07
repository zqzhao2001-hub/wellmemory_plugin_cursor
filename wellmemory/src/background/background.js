// Background service worker: 处理抓取、去重、并发锁、频率限制、设置同步、本地 Whisper 转写。

import { addRecord, listRecords, findByUrl, getRecord, updateRecord } from '../lib/db.js';
import { MSG, detectSource } from '../lib/util.js';
import { getSettings } from '../lib/settings.js';
import { redactRecord } from '../lib/redact.js';
import { detectLang, pickModelFor } from '../lib/lang-detect.js';

const inflightTabs = new Set();
const lastCaptureBySource = new Map();

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'wellmemory-capture',
    title: '抓取此页到 WellMemory',
    contexts: ['page', 'selection', 'link'],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'wellmemory-capture' && tab?.id) {
    await captureTab(tab);
  }
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd === 'capture-current-page') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) await captureTab(tab);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 这些消息是发给 offscreen document 的，bg 别抢答
  if (msg?.type === 'WHISPER_INIT' || msg?.type === 'WHISPER_STOP' || msg?.type === 'WHISPER_PING') {
    return false;
  }
  // 这是 bg 自己广播给 dashboard 的，不需要响应
  if (msg?.type === 'WHISPER_BROADCAST') {
    return false;
  }
  (async () => {
    try {
      if (msg?.type === MSG.CAPTURE_ACTIVE_TAB) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const result = tab ? await captureTab(tab) : { ok: false, error: 'no active tab' };
        sendResponse(result);
        return;
      }
      if (msg?.type === 'WHISPER_OFFSCREEN_READY') {
        offscreenReady = true;
        if (offscreenReadyResolvers.length) {
          offscreenReadyResolvers.forEach((r) => r());
          offscreenReadyResolvers.length = 0;
        }
        sendResponse({ ok: true });
        return;
      }
      if (msg?.type === MSG.GET_RECENT) {
        const records = await listRecords({ limit: msg.limit || 5 });
        sendResponse({ ok: true, records });
        return;
      }
      if (msg?.type === 'WHISPER_START') {
        startWhisper(msg.recordId)
          .then((r) => sendResponse(r))
          .catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
        return; // async
      }
      if (msg?.type === 'WHISPER_STOP_REQUEST') {
        stopWhisper()
          .then((r) => sendResponse(r))
          .catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
        return;
      }
      if (msg?.type === 'WHISPER_TRANSCRIBE_PROGRESS') {
        // offscreen 报来的进度 / 段落，直接广播给 dashboard
        // 同时把 segment 累计写入当前 record（避免中途断开丢失）
        if (msg.kind === 'segment' && currentJob) {
          appendSegmentToRecord(currentJob.recordId, msg.text).catch(() => {});
        }
        chrome.runtime.sendMessage({ type: 'WHISPER_BROADCAST', ...msg }).catch(() => {});
        sendResponse({ ok: true });
        return;
      }
      sendResponse({ ok: false, error: 'unknown message' });
    } catch (err) {
      console.error('[WellMemory bg]', err);
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
  })();
  return true;
});

async function captureTab(tab) {
  if (!tab?.id || !tab.url) return { ok: false, error: 'invalid tab' };
  const url = tab.url;

  if (/^chrome:\/\//.test(url) || /^chrome-extension:\/\//.test(url) || /^about:/.test(url)) {
    notify('无法抓取', '此页面被浏览器限制，无法注入脚本');
    return { ok: false, error: 'restricted page' };
  }

  if (inflightTabs.has(tab.id)) {
    return { ok: false, error: '该页面正在抓取中…' };
  }
  inflightTabs.add(tab.id);

  try {
    const settings = await getSettings();
    const meta = detectSource(url);

    if (settings.sources && settings.sources[meta.source] === false) {
      notify('已跳过', `${meta.source} 来源已在设置中关闭`);
      return { ok: false, error: 'source disabled' };
    }

    // 同源最小间隔（仅对 AI 平台施加）
    if (meta.type === 'ai-chat' && settings.minIntervalSec > 0) {
      const last = lastCaptureBySource.get(meta.source) || 0;
      const elapsed = (Date.now() - last) / 1000;
      if (elapsed < settings.minIntervalSec) {
        const wait = Math.ceil(settings.minIntervalSec - elapsed);
        notify('请稍后再试', `${meta.source} 抓取冷却中，还需 ${wait} 秒`);
        return { ok: false, error: `cooldown ${wait}s` };
      }
    }

    // URL 去重窗口
    if (settings.dedupWindowSec > 0) {
      const existing = await findByUrl(url);
      const recent = existing.find(
        (r) => Date.now() - r.capturedAt < settings.dedupWindowSec * 1000
      );
      if (recent) {
        notify('已跳过', `同一 URL ${settings.dedupWindowSec} 秒内已抓取过`);
        return { ok: false, error: 'dedup', id: recent.id };
      }
    }

    let payload = await tryRequestFromContent(tab.id);
    if (!payload) {
      payload = await injectAndCapture(tab.id, meta.source);
    }
    if (!payload) {
      payload = {
        ...meta,
        url,
        title: tab.title || url,
        content: '',
        capturedAt: Date.now(),
        meta: { fallback: true },
      };
    }

    // 把"是否抓字幕"等设置传给 content script 做参考的逻辑放在 content 里读 chrome.storage；
    // 这里再做最终入库前的脱敏与字幕剥离兜底。
    payload = applySettingsAtSink(payload, settings);
    if (settings.redactSecrets) payload = redactRecord(payload);

    const id = await addRecord(payload);
    if (meta.type === 'ai-chat') lastCaptureBySource.set(meta.source, Date.now());
    notify('已保存到 WellMemory', payload.title || payload.url);
    return { ok: true, id };
  } finally {
    inflightTabs.delete(tab.id);
  }
}

async function tryRequestFromContent(tabId) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: MSG.GET_PAGE_INFO });
    return res?.payload || null;
  } catch (e) {
    return null;
  }
}

async function injectAndCapture(tabId, source) {
  // 已开的标签页可能没有 content script（manifest 改动后未刷新），按需注入一次。
  const filesBySource = {
    chatgpt: ['src/content/_extractor.js', 'src/content/chatgpt.js'],
    claude: ['src/content/_extractor.js', 'src/content/claude.js'],
    gemini: ['src/content/_extractor.js', 'src/content/gemini.js'],
    youtube: ['src/content/youtube.js'],
    bilibili: ['src/content/bilibili.js'],
    web: ['src/content/generic.js'],
  };
  const files = filesBySource[source] || filesBySource.web;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files });
    return await tryRequestFromContent(tabId);
  } catch (err) {
    console.warn('[WellMemory] inject failed', source, err);
    return null;
  }
}

function applySettingsAtSink(payload, settings) {
  if (!payload) return payload;
  // 视频字幕兜底：如果用户关闭了字幕抓取但 content 里仍把字幕带出来了，截掉
  if (payload.source === 'youtube' && settings.fetchYoutubeTranscript === false) {
    payload = stripTranscript(payload);
  }
  if (payload.source === 'bilibili' && settings.fetchBilibiliSubtitle === false) {
    payload = stripTranscript(payload);
  }
  return payload;
}

function stripTranscript(p) {
  if (!p) return p;
  const next = { ...p };
  if (typeof next.content === 'string') {
    next.content = next.content.replace(/\n## 字幕[\s\S]*$/m, '').trim();
  }
  if (next.meta) next.meta = { ...next.meta, hasTranscript: false };
  return next;
}

function notify(title, message) {
  try {
    chrome.action.setBadgeText({ text: '✓' });
    chrome.action.setBadgeBackgroundColor({ color: '#5b8def' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2000);
    console.log(`[WellMemory] ${title}: ${message || ''}`);
  } catch (e) {}
}

// ─────────────────────────────────────────────────────────────────────────
// 本地 Whisper 转写（tabCapture + offscreen document）
// ─────────────────────────────────────────────────────────────────────────

const OFFSCREEN_PATH = 'src/offscreen/whisper.html';
let currentJob = null;
let offscreenReady = false;
const offscreenReadyResolvers = [];

async function startWhisper(recordId) {
  if (currentJob) {
    return { ok: false, error: '已有转写任务在进行，请先停止当前任务' };
  }
  // 进入新任务前，确保没有遗留的 offscreen 文档（避免上次失败留下的孤儿 stream）
  try {
    const existing = await chrome.runtime
      .getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
      .catch(() => []);
    if (Array.isArray(existing) && existing.length) {
      try { await chrome.offscreen.closeDocument(); } catch (e) {}
      offscreenReady = false;
      await new Promise((r) => setTimeout(r, 200));
    }
  } catch (e) {}

  const r = await getRecord(recordId);
  if (!r) return { ok: false, error: '记录不存在' };
  if (!['youtube', 'bilibili'].includes(r.source)) {
    return { ok: false, error: '该来源不支持本地转写（仅 YouTube / bilibili）' };
  }

  // 找到正在播视频的 tab：精确匹配 URL，再退到 host 匹配
  const tab = await findVideoTab(r.url);
  if (!tab) {
    return {
      ok: false,
      error: '没找到对应的视频标签页。请先打开该视频并开始播放，再点开始转写。',
    };
  }

  const lang = detectLang(r.title, r.meta?.channel, r.meta?.up, r.content);
  const model = pickModelFor(lang);
  const jobId = `w_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  // tabCapture 必须由 user gesture 触发；service worker 中调用要靠 getMediaStreamId
  let streamId;
  try {
    streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: tab.id,
    });
  } catch (e) {
    const msg = String(e?.message || e);
    if (msg.includes('active stream')) {
      return {
        ok: false,
        error: '该标签页已存在音频捕获流（可能上次未正常关闭）。请关闭并重新打开视频标签页后再试。',
      };
    }
    return { ok: false, error: '无法捕获标签页音频：' + msg };
  }

  await ensureOffscreen();

  currentJob = {
    jobId,
    recordId,
    tabId: tab.id,
    lang,
    startedAt: Date.now(),
    transcriptHeader: `\n\n## 文稿（本地 Whisper · ${model.id} · ${lang === 'zh' ? '中文' : '英文'}）\n\n`,
    headerWritten: false,
  };

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'WHISPER_INIT',
      jobId, streamId, lang, recordId,
    });
    if (!res?.ok) {
      currentJob = null;
      return { ok: false, error: res?.error || 'offscreen 初始化失败' };
    }
  } catch (e) {
    currentJob = null;
    return { ok: false, error: 'offscreen 初始化异常：' + (e.message || e) };
  }
  return { ok: true, jobId, lang, model: model.id };
}

async function stopWhisper() {
  if (!currentJob) return { ok: false, error: '没有正在进行的任务' };
  let fullText = '';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'WHISPER_STOP', jobId: currentJob.jobId });
    fullText = res?.fullText || '';
  } catch (e) {
    console.warn('[WellMemory] stop whisper err', e);
  }
  // 关掉 offscreen 释放内存（下次再开会重建）
  try { await chrome.offscreen.closeDocument(); } catch (e) {}
  offscreenReady = false;
  const recordId = currentJob.recordId;
  currentJob = null;
  // 通知前端
  chrome.runtime.sendMessage({ type: 'WHISPER_BROADCAST', kind: 'done', recordId }).catch(() => {});
  return { ok: true, recordId, fullText };
}

async function ensureOffscreen() {
  if (!chrome.offscreen) throw new Error('当前 Chrome 不支持 offscreen API（需 109+）');
  const existing = await chrome.runtime
    .getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
    .catch(() => []);
  if (Array.isArray(existing) && existing.length) {
    if (!offscreenReady) {
      // 文档存在但还没握手成功（极少见），ping 一次
      await pingOffscreen();
    }
    return;
  }
  offscreenReady = false;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'],
    justification: '本地 Whisper 转写需要 MediaStream / AudioContext。',
  });
  await waitForOffscreenReady(8000);
}

function waitForOffscreenReady(timeoutMs) {
  if (offscreenReady) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('offscreen 启动超时')), timeoutMs);
    offscreenReadyResolvers.push(() => {
      clearTimeout(timer);
      resolve();
    });
    // 同时启动主动 ping 重试
    pingOffscreen().catch(() => {});
  });
}

async function pingOffscreen() {
  for (let i = 0; i < 20; i++) {
    try {
      const r = await chrome.runtime.sendMessage({ type: 'WHISPER_PING' });
      if (r?.ok) {
        offscreenReady = true;
        offscreenReadyResolvers.forEach((res) => res());
        offscreenReadyResolvers.length = 0;
        return;
      }
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function findVideoTab(url) {
  // 先精确匹配（去掉 query）
  const target = stripQuery(url);
  const all = await chrome.tabs.query({});
  let best = null;
  for (const t of all) {
    if (!t.url) continue;
    if (stripQuery(t.url) === target) return t;
  }
  // 退而求其次：host + path 前缀
  try {
    const u = new URL(url);
    for (const t of all) {
      try {
        const tu = new URL(t.url);
        if (tu.host === u.host && tu.pathname === u.pathname) return t;
      } catch (e) {}
    }
    // 再次：host + 路径任意 video id 出现
    for (const t of all) {
      if (t.url && t.url.includes(u.host)) {
        if (best == null) best = t;
      }
    }
  } catch (e) {}
  return best;
}

function stripQuery(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch (e) {
    return url;
  }
}

async function appendSegmentToRecord(recordId, text) {
  if (!recordId || !text) return;
  const r = await getRecord(recordId);
  if (!r) return;
  let body = r.content || '';
  if (!currentJob.headerWritten) {
    body = body.trim() + currentJob.transcriptHeader;
    currentJob.headerWritten = true;
  }
  body += text + '\n';
  await updateRecord(recordId, {
    content: body,
    meta: { ...(r.meta || {}), hasTranscript: true, transcriptSource: 'whisper-local' },
  });
}
