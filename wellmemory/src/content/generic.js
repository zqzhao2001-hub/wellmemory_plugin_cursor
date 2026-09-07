// 通用网页正文抓取：使用一组启发式规则简化的 Readability。

(function () {
  if (window.__wellmemoryGeneric) return;
  window.__wellmemoryGeneric = true;

  const clean = (s) => (s || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  const NEGATIVE = /comment|nav|sidebar|footer|header|ad-|ads|promo|banner|share|social|cookie|subscribe|newsletter|related|recommend/i;
  const POSITIVE = /article|content|main|post|entry|story|body/i;

  function score(node) {
    if (!node || node.nodeType !== 1) return -Infinity;
    const id = node.id || '';
    const cls = node.className && typeof node.className === 'string' ? node.className : '';
    let s = 0;
    if (POSITIVE.test(id) || POSITIVE.test(cls)) s += 25;
    if (NEGATIVE.test(id) || NEGATIVE.test(cls)) s -= 25;
    const text = node.innerText || '';
    s += Math.min(text.length / 100, 50);
    const ps = node.querySelectorAll('p').length;
    s += ps * 3;
    return s;
  }

  function pickBest() {
    const candidates = Array.from(
      document.querySelectorAll('article, main, [role="main"], section, div')
    );
    if (!candidates.length) return document.body;
    let best = document.body;
    let bestScore = score(document.body);
    for (const c of candidates) {
      const sc = score(c);
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    return best;
  }

  function getMetaDesc() {
    return (
      document.querySelector('meta[name="description"]')?.content ||
      document.querySelector('meta[property="og:description"]')?.content ||
      ''
    );
  }

  function buildPayload() {
    const article = pickBest();
    const text = clean(article.innerText || '');
    const desc = clean(getMetaDesc());
    const title = clean(document.title);
    return {
      source: 'web',
      type: 'page',
      url: location.href,
      title,
      content: (desc ? `## 摘要\n${desc}\n\n## 正文\n` : '## 正文\n') + text,
      meta: {
        host: location.hostname,
        chars: text.length,
        description: desc,
      },
      capturedAt: Date.now(),
    };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'GET_PAGE_INFO') {
      sendResponse({ ok: true, payload: buildPayload() });
    }
    return true;
  });
})();
