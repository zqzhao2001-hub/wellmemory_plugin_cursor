// 极简语种判定：用 CJK 字符占比判断中英文，决定 Whisper 模型大小。
// 输入：title / desc / 通常是 record 的 meta 文本
// 输出："zh" | "en"

export function detectLang(...texts) {
  const all = texts.filter(Boolean).join('\n');
  if (!all) return 'en';
  let cjk = 0;
  let letters = 0;
  for (const ch of all) {
    const code = ch.codePointAt(0);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||  // CJK 统一汉字
      (code >= 0x3400 && code <= 0x4dbf) ||  // CJK 扩展 A
      (code >= 0xf900 && code <= 0xfaff)
    ) {
      cjk += 1;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      letters += 1;
    }
  }
  // 只要有 ≥ 5% 的汉字（且 ≥ 5 个），就当作中文
  if (cjk >= 5 && cjk * 20 >= cjk + letters) return 'zh';
  return 'en';
}

export function pickModelFor(lang) {
  // 中文用 base，英文用 tiny；都是 multilingual 版（支持中英双语）
  if (lang === 'zh') return { id: 'whisper-base', sizeMb: 145 };
  return { id: 'whisper-tiny', sizeMb: 75 };
}
