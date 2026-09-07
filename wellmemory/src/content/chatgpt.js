// ChatGPT (chatgpt.com / chat.openai.com) capture: 只抓对话内容。

(function () {
  if (window.__wellmemoryChatGPT) return;
  window.__wellmemoryChatGPT = true;

  function extractTurns() {
    const turns = [];
    const nodes = document.querySelectorAll('[data-message-author-role]');
    nodes.forEach((n) => {
      const role = n.getAttribute('data-message-author-role') || 'unknown';
      // ChatGPT 消息内部真正的正文一般在 .markdown 或 [data-message-id] 里的内容容器
      const body = n.querySelector('.markdown') || n;
      const md = window.__wmExtractor.nodeToMarkdown(body, [
        '.sr-only',
        '[data-testid="copy-turn-action-button"]',
        '[data-testid="good-response-turn-action-button"]',
        '[data-testid="bad-response-turn-action-button"]',
        '[data-testid="voice-play-turn-action-button"]',
      ]);
      if (md) turns.push({ role, content: md });
    });
    return turns;
  }

  function buildPayload() {
    const turns = extractTurns();
    const title = (document.title || '').replace(/\s*[-|·]\s*ChatGPT.*$/i, '').trim() || document.title;
    const content = turns.map((t) => `### ${t.role}\n\n${t.content}`).join('\n\n---\n\n');
    return {
      source: 'chatgpt',
      type: 'ai-chat',
      url: location.href,
      title,
      content,
      meta: { turnCount: turns.length },
      turns,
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
