// 第三方"贴 URL 出文稿/总结"工具的注册表。
// 加新工具只需在这里追加一项；UI 会自动识别。
//
// 字段说明：
// - id              唯一 id
// - name            按钮上显示的名字
// - desc            tooltip / 描述
// - supports        ['youtube','bilibili','xiaohongshu','any']  适用来源
// - tier            'recommended' | 'more'  推荐级别（默认显示 / 折叠在"更多"里）
// - needsLogin      true 时按钮加个小角标提示
// - autofill        true 表示 buildUrl 返回的链接打开后会自动填好 URL；
//                   false 表示打开站点后还要让用户粘贴一下（我们会自动复制到剪贴板）
// - buildUrl(url)   返回最终跳转地址

const enc = encodeURIComponent;

export const TRANSCRIBERS = [
  // ───── 推荐：覆盖最广 ─────
  {
    id: 'anytocopy',
    name: 'AnyToCopy',
    desc: '50+ 平台一站式提取（YouTube / B 站 / 小红书 / 抖音…）',
    supports: ['youtube', 'bilibili', 'xiaohongshu', 'any'],
    tier: 'recommended',
    needsLogin: false,
    autofill: true,
    buildUrl: (url) => `https://anytocopy.com/?url=${enc(url)}`,
  },
  {
    id: 'bibigpt',
    name: 'BibiGPT',
    desc: '中文 AI 视频总结，支持 20+ 平台',
    supports: ['youtube', 'bilibili', 'xiaohongshu', 'any'],
    tier: 'recommended',
    needsLogin: true,
    autofill: true,
    buildUrl: (url) => `https://bibigpt.co/?url=${enc(url)}`,
  },
  {
    id: 'youtube_transcript_dev',
    name: 'YouTubeTranscript.dev',
    desc: '含无字幕视频的 AI 音轨转写，免登录 10 次/月',
    supports: ['youtube'],
    tier: 'recommended',
    needsLogin: false,
    autofill: true,
    buildUrl: (url) => `https://www.youtubetranscript.dev/?url=${enc(url)}`,
  },
  {
    id: 'yttranscript_ai',
    name: 'YTTranscript.AI',
    desc: 'YouTube 字幕快速提取，免登录',
    supports: ['youtube'],
    tier: 'recommended',
    needsLogin: false,
    autofill: false,
    buildUrl: (url) => `https://yttranscript.ai/?url=${enc(url)}`,
  },
  {
    id: 'bibz',
    name: 'bibz.me',
    desc: '走 B 站官方接口提取字幕，免费',
    supports: ['bilibili'],
    tier: 'recommended',
    needsLogin: true,
    autofill: false,
    buildUrl: (url) => `https://bibz.me/subtitle-extractor?url=${enc(url)}`,
  },
  {
    id: 'kedou',
    name: '蝌蚪文本解析',
    desc: '国内站点，小红书 / B 站文案表现好',
    supports: ['bilibili', 'xiaohongshu', 'any'],
    tier: 'recommended',
    needsLogin: false,
    autofill: false,
    buildUrl: (url) => `https://www.kedou.life/etext/?url=${enc(url)}`,
  },

  // ───── 更多 ─────
  {
    id: 'kedou_xhs',
    name: '蝌蚪 · 小红书',
    desc: '小红书专用入口',
    supports: ['xiaohongshu'],
    tier: 'more',
    autofill: false,
    buildUrl: (url) => `https://www.kedou.life/etext/xiaohongshu?url=${enc(url)}`,
  },
  {
    id: 'anytocopy_xhs',
    name: 'AnyToCopy · 小红书',
    desc: 'AnyToCopy 小红书专用入口',
    supports: ['xiaohongshu'],
    tier: 'more',
    autofill: true,
    buildUrl: (url) => `https://anytocopy.com/zh-CN/xiaohongshu?url=${enc(url)}`,
  },
  {
    id: 'hongdou',
    name: '红抖 AI',
    desc: '抖音 / 小红书 视频文案提取',
    supports: ['xiaohongshu', 'any'],
    tier: 'more',
    autofill: false,
    buildUrl: (url) => `https://hd.jianliai.com/video-to-text-tool/?url=${enc(url)}`,
  },
  {
    id: 'tubescript',
    name: 'TubeScript',
    desc: 'YouTube 字幕，免账号 2 次/天',
    supports: ['youtube'],
    tier: 'more',
    autofill: false,
    buildUrl: (url) => `https://tubescript.cc/?url=${enc(url)}`,
  },
  {
    id: 'videotranscriber_ai',
    name: 'VideoTranscriber.ai',
    desc: '99.9% 准确率，免注册 4 次/天',
    supports: ['youtube', 'any'],
    tier: 'more',
    autofill: true,
    buildUrl: (url) => `https://videotranscriber.ai/cn/video-to-text?url=${enc(url)}`,
  },
];

export function transcribersFor(source, enabledIds = null) {
  return TRANSCRIBERS.filter((t) => {
    if (enabledIds && Array.isArray(enabledIds) && !enabledIds.includes(t.id)) return false;
    return t.supports.includes(source) || t.supports.includes('any');
  });
}

export function getTranscriber(id) {
  return TRANSCRIBERS.find((t) => t.id === id);
}
