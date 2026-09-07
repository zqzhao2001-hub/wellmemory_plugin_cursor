// Claude (claude.ai) capture: 只抓对话内容。

(function () {
  if (window.__wellmemoryClaude) return;
  window.__wellmemoryClaude = true;

  function collectMessageNodes() {
    const set = new Set();
    document.querySelectorAll('[data-testid="user-message"]').forEach((n) => set.add(n));
    document
      .querySelectorAll('[data-is-streaming], .font-claude-message, .font-claude-response')
      .forEach((n) => set.add(n));
    // 兜底：data-testid 以 message- 开头
    document.querySelectorAll('[data-testid^="message-"]').forEach((n) => set.add(n));
    return Array.from(set);
  }

  function inferRole(node) {
    const id = (node.getAttribute('data-testid') || '').toLowerCase();
    if (id.includes('user')) return 'user';
    if (id.includes('assistant')) return 'assistant';
    if (node.classList.contains('font-claude-message') || node.classList.contains('font-claude-response')) {
      return 'assistant';
    }
    return 'unknown';
  }

  function extractTurns() {
    let nodes = collectMessageNodes();
    nodes.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const turns = [];
    nodes.forEach((n) => {
      const role = inferRole(n);
      const md = window.__wmExtractor.nodeToMarkdown(n);
      if (md) turns.push({ role, content: md });
    });
    return turns;
  }

  function buildPayload() {
    const turns = extractTurns();
    const title = (document.title || '').replace(/\s*[-|·]\s*Claude.*$/i, '').trim() || document.title;
    const content = turns.map((t) => `### ${t.role}\n\n${t.content}`).join('\n\n---\n\n');
    return {
      source: 'claude',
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
