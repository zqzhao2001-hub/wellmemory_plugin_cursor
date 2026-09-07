// YouTube capture: 标题、频道、URL、时长、描述；字幕仅在用户开启时抓取。

(function () {
  if (window.__wellmemoryYouTube) return;
  window.__wellmemoryYouTube = true;

  const SETTINGS_KEY = 'wm_settings_v1';

  const clean = (s) => (s || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  function getMeta() {
    const title =
      document.querySelector('h1.title, h1.ytd-watch-metadata, h1.style-scope.ytd-video-primary-info-renderer')
        ?.innerText ||
      document.querySelector('meta[name="title"]')?.content ||
      document.title;
    const channel =
      document.querySelector('ytd-channel-name #text a, ytd-channel-name a')?.innerText ||
      document.querySelector('link[itemprop="name"]')?.getAttribute('content') ||
      '';
    const description =
      document.querySelector('#description ytd-text-inline-expander, #description-inline-expander')?.innerText ||
      document.querySelector('meta[name="description"]')?.content ||
      '';
    return { title: clean(title), channel: clean(channel), description: clean(description) };
  }

  async function getSettings() {
    try {
      const raw = await chrome.storage.local.get(SETTINGS_KEY);
      return raw[SETTINGS_KEY] || {};
    } catch (e) {
      return {};
    }
  }

  function fetchPlayerResponse() {
    // YouTube 把 ytInitialPlayerResponse 也以 inline <script> 写在 HTML 里。
    // 我们直接在 DOM 里找包含这个变量的 <script> 节点，正则提取 JSON 字面量。
    // 走这条路是为了 **避免注入 inline script**（Chromium 的 CSP 在 youtube.com / bilibili.com 上会拒）。
    try {
      const scripts = document.querySelectorAll('script');
      for (const s of scripts) {
        const t = s.textContent || '';
        if (!t.includes('ytInitialPlayerResponse')) continue;
        const m = t.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:var|window\.|<\/script>|$)/);
        if (m) {
          try { return JSON.parse(m[1]); } catch (e) {}
        }
      }
    } catch (e) {}
    // 退路：YouTube 把它挂在 ytcfg 上的某些字段
    try {
      // 部分页面会暴露在 <ytd-app> 上下文里，这里没法拿到，返回 null 让上游 fallback
    } catch (e) {}
    return null;
  }

  async function fetchTranscript(player) {
    try {
      const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      if (!tracks.length) return '';
      const pick =
        tracks.find((t) => /zh/i.test(t.languageCode || '')) ||
        tracks.find((t) => /en/i.test(t.languageCode || '')) ||
        tracks[0];
      if (!pick?.baseUrl) return '';
      const url = pick.baseUrl + '&fmt=json3';
      const res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) return '';
      const data = await res.json();
      const lines = [];
      (data.events || []).forEach((ev) => {
        if (!ev.segs) return;
        const t = ev.segs.map((s) => s.utf8).join('').replace(/\n/g, ' ').trim();
        if (t) {
          const sec = Math.floor((ev.tStartMs || 0) / 1000);
          const m = Math.floor(sec / 60);
          const s = sec % 60;
          lines.push(`[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}] ${t}`);
        }
      });
      return lines.join('\n');
    } catch (e) {
      return '';
    }
  }

  async function buildPayload() {
    const settings = await getSettings();
    const meta = getMeta();
    const player = fetchPlayerResponse();
    const videoDetails = player?.videoDetails || {};
    const wantTranscript = settings.fetchYoutubeTranscript === true;
    const transcript = wantTranscript ? await fetchTranscript(player) : '';
    const lengthSec = parseInt(videoDetails.lengthSeconds || '0', 10) || 0;
    const content =
      `# ${meta.title}\n` +
      `频道：${meta.channel || videoDetails.author || ''}\n` +
      `URL：${location.href}\n` +
      `时长：${formatDuration(lengthSec)}\n\n` +
      (meta.description ? `## 简介\n${meta.description}\n\n` : '') +
      (transcript ? `## 字幕\n${transcript}` : '');
    return {
      source: 'youtube',
      type: 'video',
      url: location.href,
      title: meta.title,
      content,
      meta: {
        channel: meta.channel || videoDetails.author || '',
        videoId: videoDetails.videoId || '',
        lengthSeconds: lengthSec,
        hasTranscript: !!transcript,
      },
      capturedAt: Date.now(),
    };
  }

  function formatDuration(sec) {
    if (!sec) return '';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'GET_PAGE_INFO') {
      buildPayload().then((payload) => sendResponse({ ok: true, payload }));
      return true;
    }
  });
})();
