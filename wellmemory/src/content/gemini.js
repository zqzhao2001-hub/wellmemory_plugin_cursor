// Gemini (gemini.google.com / aistudio.google.com) capture: 只抓对话内容。

(function () {
  if (window.__wellmemoryGemini) return;
  window.__wellmemoryGemini = true;

  // Gemini 把消息正文放在这些容器里
  // 用户问题：user-query 内的 .query-text
  // 模型回复：model-response 内的 .markdown / message-content / .model-response-text
  const USER_BODY_SELECTORS = ['.query-text', '.query-content', '.user-query-bubble-with-background'];
  const ASSISTANT_BODY_SELECTORS = [
    '.markdown',
    '.model-response-text',
    'message-content',
    '.response-content',
  ];

  function pickBody(node, selectors) {
    for (const sel of selectors) {
      const el = node.querySelector(sel);
      if (el) return el;
    }
    return node;
  }

  function extractTurns() {
    const turns = [];
    const items = [];
    document.querySelectorAll('user-query, [data-test-id="user-query"]').forEach((n) =>
      items.push({ role: 'user', node: n })
    );
    document.querySelectorAll('model-response, [data-test-id="model-response"]').forEach((n) =>
      items.push({ role: 'assistant', node: n })
    );

    if (!items.length) {
      // aistudio.google.com 等场景：用 turn 容器
      document.querySelectorAll('ms-chat-turn, [data-turn-role]').forEach((n) => {
        const role = n.getAttribute('data-turn-role') || (n.querySelector('[data-turn-role="user"]') ? 'user' : 'assistant');
        items.push({ role, node: n });
      });
    }

    if (!items.length) return [];

    items.sort((a, b) => (a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    items.forEach(({ role, node }) => {
      const body = pickBody(node, role === 'user' ? USER_BODY_SELECTORS : ASSISTANT_BODY_SELECTORS);
      // 把"显示思路 / 思考过程 / Show thinking" 这种折叠区从克隆里整体移除
      const md = window.__wmExtractor.nodeToMarkdown(body, [
        '[aria-label*="思路"]',
        '[aria-label*="思考"]',
        '[aria-label*="thinking" i]',
        '[aria-label*="thoughts" i]',
        '[data-test-id="thoughts"]',
        '[data-test-id*="thought"]',
        '.thinking-process',
        '.thought-chip',
        '.response-actions',
        '.rating-buttons',
        '[role="toolbar"]',
        '[role="menu"]',
      ]);
      if (md) turns.push({ role, content: md });
    });
    return turns;
  }

  function buildPayload() {
    const turns = extractTurns();
    const title = (document.title || '').replace(/\s*[-|·]\s*Gemini.*$/i, '').trim() || document.title;
    const content = turns.map((t) => `### ${t.role}\n\n${t.content}`).join('\n\n---\n\n');
    return {
      source: 'gemini',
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
