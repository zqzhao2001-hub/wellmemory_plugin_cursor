# WellMemory

一个本地优先的 Chrome 扩展，把你浏览过的 AI 对话、视频、网页一键归档到 IndexedDB，构建个人记忆池。

## 支持的来源

- **AI 对话**：ChatGPT (`chatgpt.com` / `chat.openai.com`)、Claude (`claude.ai`)、Gemini (`gemini.google.com`、`aistudio.google.com`)
- **视频**：YouTube（含字幕）、bilibili（含字幕）
- **通用网页**：使用启发式正文提取，把主体文字归档下来

## 功能

- Popup 一键抓取当前页面
- 全局快捷键：`Cmd+Shift+S` (macOS) / `Ctrl+Shift+S` (Win/Linux)
- 右键菜单：`抓取此页到 WellMemory`
- Dashboard：搜索 / 按来源 & 类型筛选 / 查看详情 / 复制 / 单条导出 Markdown
- 全库导出：JSON、Markdown
- 全部数据本地保存在浏览器的 IndexedDB（不上传）

## 安装（开发者模式）

1. 打开 `chrome://extensions/`
2. 右上角开启 **开发者模式**
3. 点击 **加载已解压的扩展程序**，选择本仓库下的 `wellmemory/` 目录
4. 钉住扩展图标，开始使用

## 用法

- 浏览到任意支持的页面，点扩展图标 → **抓取此页**
- 或按 `Cmd/Ctrl + Shift + S`
- 在 Popup 中点 **查看全部 ›** 进入 Dashboard，搜索 / 浏览 / 导出

## 数据结构

每条记录的字段：

```json
{
  "id": 1,
  "source": "chatgpt | claude | gemini | youtube | bilibili | web",
  "type": "ai-chat | video | page",
  "url": "https://...",
  "title": "页面标题",
  "content": "结构化的纯文本（AI 对话每轮、视频字幕等）",
  "meta": { "any": "extra" },
  "turns": [{ "role": "user|assistant", "content": "..." }],
  "capturedAt": 1731600000000
}
```

## 目录结构

```
wellmemory/
├── manifest.json
├── icons/                 # 16/32/48/128 px 图标
├── scripts/gen_icons.py   # 图标生成脚本（仅开发用）
└── src/
    ├── background/background.js   # service worker
    ├── content/
    │   ├── chatgpt.js
    │   ├── claude.js
    │   ├── gemini.js
    │   ├── youtube.js
    │   ├── bilibili.js
    │   └── generic.js             # 通用网页提取
    ├── lib/
    │   ├── db.js                  # IndexedDB 封装
    │   └── util.js
    ├── popup/{popup.html,.css,.js}
    └── dashboard/{dashboard.html,.css,.js}
```

## 后续扩展点

- 接入远程同步：在 `src/background/background.js` 的 `addRecord` 后挂个钩子，把数据 POST 到你自己的 API（Notion、Supabase、自建 Postgres、Webhook）
- 自动抓取：在 content script 里监听 `MutationObserver`，对话长度变化达到阈值时自动入库
- Embedding & 语义搜索：导出 JSON 后离线向量化，或在 Dashboard 集成本地 embedding（如 `transformers.js`）

## 已知限制

- ChatGPT/Claude/Gemini 的 DOM 结构会变，相应选择器可能需要随时间更新（在各 content script 顶部已用启发式选择器，便于维护）。
- YouTube 字幕走的是公开的 `timedtext` 端点，遇到关闭字幕的视频拿不到。
- bilibili 字幕需要登录态（如果是登录可见字幕），扩展使用 `credentials: include` 已可读取已登录用户能看到的字幕。
- 受限页面（`chrome://`、Chrome Web Store 等）不能注入脚本，无法抓取。
