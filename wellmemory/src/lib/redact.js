// 入库前的内容脱敏：邮箱、手机号、信用卡号、常见 API key / token / Bearer。
// 只在 record.content 这种纯文本字段上做替换，不改 URL/title。

const PATTERNS = [
  // 邮箱
  { name: 'email', re: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, mask: () => '[redacted-email]' },
  // 中国大陆手机号
  { name: 'cn-phone', re: /(?<!\d)1[3-9]\d{9}(?!\d)/g, mask: () => '[redacted-phone]' },
  // 信用卡号（13~19 位连续数字，简单粗略）
  { name: 'card', re: /\b(?:\d[ -]?){13,19}\b/g, mask: (m) => (m.replace(/\D/g, '').length >= 13 ? '[redacted-card]' : m) },
  // OpenAI / 通用 sk- 风格 key
  { name: 'sk-key', re: /\bsk-[A-Za-z0-9_\-]{20,}\b/g, mask: () => '[redacted-key]' },
  // GitHub PAT
  { name: 'gh-pat', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, mask: () => '[redacted-token]' },
  // Bearer token
  { name: 'bearer', re: /\bBearer\s+[A-Za-z0-9._\-]{20,}\b/g, mask: () => 'Bearer [redacted-token]' },
  // 看起来像 JWT
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, mask: () => '[redacted-jwt]' },
  // AWS Access Key Id
  { name: 'aws', re: /\bAKIA[0-9A-Z]{16}\b/g, mask: () => '[redacted-aws-key]' },
];

export function redactText(text) {
  if (!text || typeof text !== 'string') return text;
  let out = text;
  for (const p of PATTERNS) {
    out = out.replace(p.re, (m) => p.mask(m));
  }
  return out;
}

export function redactRecord(record) {
  if (!record) return record;
  const r = { ...record };
  if (typeof r.content === 'string') r.content = redactText(r.content);
  if (Array.isArray(r.turns)) {
    r.turns = r.turns.map((t) => ({ ...t, content: redactText(t.content || '') }));
  }
  return r;
}
