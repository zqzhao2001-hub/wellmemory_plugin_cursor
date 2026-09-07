// bilibili capture: 标题、UP 主、URL、简介；字幕仅在用户开启时抓，且不带登录态。

(function () {
  if (window.__wellmemoryBili) return;
  window.__wellmemoryBili = true;

  const SETTINGS_KEY = 'wm_settings_v1';

  const clean = (s) => (s || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  function getMeta() {
    const title =
      document.querySelector('h1.video-title, h1[title]')?.getAttribute('title') ||
      document.querySelector('h1.video-title, h1[title]')?.innerText ||
      document.querySelector('meta[property="og:title"]')?.content ||
      document.title;
    const up =
      document.querySelector('.up-name, .up-detail-top a')?.innerText ||
      document.querySelector('meta[itemprop="author"]')?.content ||
      '';
    const description =
      document.querySelector('.basic-desc-info, #v_desc, .desc-info-text')?.innerText ||
      document.querySelector('meta[property="og:description"]')?.content ||
      '';
    return { title: clean(title), up: clean(up), description: clean(description) };
  }

  function parseBV() {
    const m = location.pathname.match(/\/video\/(BV[\w]+)/);
    return m ? m[1] : '';
  }

  async function getSettings() {
    try {
      const raw = await chrome.storage.local.get(SETTINGS_KEY);
      return raw[SETTINGS_KEY] || {};
    } catch (e) {
      return {};
    }
  }

  async function fetchCidByBv(bv) {
    // 公开端点，不需要登录态。返回 data: { cid, ... }
    try {
      const r = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${bv}`, {
        credentials: 'omit',
      });
      if (!r.ok) return '';
      const d = await r.json();
      return d?.data?.cid || d?.data?.pages?.[0]?.cid || '';
    } catch (e) {
      return '';
    }
  }

  async function fetchSubtitle(bv, cid) {
    if (!bv || !cid) return '';
    try {
      const url1 = `https://api.bilibili.com/x/player/v2?bvid=${bv}&cid=${cid}`;
      const r1 = await fetch(url1, { credentials: 'omit' });
      if (!r1.ok) return '';
      const d1 = await r1.json();
      const list = d1?.data?.subtitle?.subtitles || [];
      if (!list.length) return '';
      const pick = list.find((s) => /zh/i.test(s.lan || '')) || list[0];
      let subUrl = pick.subtitle_url || '';
      if (subUrl.startsWith('//')) subUrl = 'https:' + subUrl;
      if (!subUrl) return '';
      const r2 = await fetch(subUrl, { credentials: 'omit' });
      if (!r2.ok) return '';
      const d2 = await r2.json();
      const lines = (d2.body || []).map((seg) => {
        const sec = Math.floor(seg.from || 0);
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}] ${seg.content || ''}`;
      });
      return lines.join('\n');
    } catch (e) {
      return '';
    }
  }

  async function buildPayload() {
    const settings = await getSettings();
    const meta = getMeta();
    const bv = parseBV();
    const wantSub = settings.fetchBilibiliSubtitle === true;
    let transcript = '';
    if (wantSub && bv) {
      const cid = await fetchCidByBv(bv);
      transcript = await fetchSubtitle(bv, cid);
    }
    const content =
      `# ${meta.title}\n` +
      `UP 主：${meta.up}\n` +
      `URL：${location.href}\n` +
      (bv ? `BV：${bv}\n` : '') +
      '\n' +
      (meta.description ? `## 简介\n${meta.description}\n\n` : '') +
      (transcript ? `## 字幕\n${transcript}` : '');
    return {
      source: 'bilibili',
      type: 'video',
      url: location.href,
      title: meta.title,
      content,
      meta: {
        up: meta.up,
        bv,
        hasTranscript: !!transcript,
      },
      capturedAt: Date.now(),
    };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'GET_PAGE_INFO') {
      buildPayload().then((payload) => sendResponse({ ok: true, payload }));
      return true;
    }
  });
})();
