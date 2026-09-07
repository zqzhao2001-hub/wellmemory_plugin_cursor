// Shared utilities: source detection, content cleaning, message types.

export const MSG = {
  CAPTURE_ACTIVE_TAB: 'CAPTURE_ACTIVE_TAB',
  CAPTURE_FROM_CONTENT: 'CAPTURE_FROM_CONTENT',
  GET_RECENT: 'GET_RECENT',
  GET_PAGE_INFO: 'GET_PAGE_INFO',
  PING_CONTENT: 'PING_CONTENT',
};

export function detectSource(url) {
  if (!url) return { source: 'web', type: 'page' };
  try {
    const u = new URL(url);
    const host = u.hostname;
    if (host === 'chatgpt.com' || host === 'chat.openai.com') {
      return { source: 'chatgpt', type: 'ai-chat' };
    }
    if (host === 'claude.ai') return { source: 'claude', type: 'ai-chat' };
    if (host === 'gemini.google.com' || host === 'aistudio.google.com') {
      return { source: 'gemini', type: 'ai-chat' };
    }
    if (host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
      return { source: 'youtube', type: 'video' };
    }
    if (host === 'www.bilibili.com' || host === 'm.bilibili.com' || host.endsWith('.bilibili.com')) {
      return { source: 'bilibili', type: 'video' };
    }
    if (
      host === 'www.xiaohongshu.com' ||
      host === 'xiaohongshu.com' ||
      host === 'xhslink.com' ||
      host.endsWith('.xiaohongshu.com')
    ) {
      return { source: 'xiaohongshu', type: 'note' };
    }
    return { source: 'web', type: 'page' };
  } catch (e) {
    return { source: 'web', type: 'page' };
  }
}

export function clean(text) {
  if (!text) return '';
  return String(text).replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function safeText(node) {
  if (!node) return '';
  return clean(node.innerText || node.textContent || '');
}

export function nowISO() {
  return new Date().toISOString();
}

export function fmtDate(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
