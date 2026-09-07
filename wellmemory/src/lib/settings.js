// 用户偏好（chrome.storage.local），所有"可能影响风险"的开关默认偏保守。

const KEY = 'wm_settings_v1';

const DEFAULTS = {
  // 各来源是否启用
  sources: {
    chatgpt: true,
    claude: true,
    gemini: true,
    youtube: true,
    bilibili: true,
    xiaohongshu: true,
    web: true,
  },
  // YouTube 默认开启字幕（公开 timedtext 端点，风险极低）
  fetchYoutubeTranscript: true,
  // bilibili 字幕默认开启（公开 API，没有也只是 hasTranscript:false，没什么副作用）
  fetchBilibiliSubtitle: true,
  // 同一 URL 多少秒内被重复抓取直接当作"已抓取"
  dedupWindowSec: 60,
  // AI 平台两次抓取最小间隔（秒）
  minIntervalSec: 5,
  // 入库前自动 mask 邮箱、手机号、API key 等
  redactSecrets: true,
  // 第三方文稿工具：用户可在设置里关掉自己不喜欢的
  enabledTranscribers: null, // null = 全部启用；否则是 id 数组
};

export async function getSettings() {
  const raw = await chrome.storage.local.get(KEY);
  const v = raw[KEY] || {};
  return {
    ...DEFAULTS,
    ...v,
    sources: { ...DEFAULTS.sources, ...(v.sources || {}) },
  };
}

export async function setSettings(patch) {
  const cur = await getSettings();
  const next = {
    ...cur,
    ...patch,
    sources: { ...cur.sources, ...(patch.sources || {}) },
  };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

export async function resetSettings() {
  await chrome.storage.local.set({ [KEY]: { ...DEFAULTS } });
  return { ...DEFAULTS };
}

export const DEFAULT_SETTINGS = DEFAULTS;
