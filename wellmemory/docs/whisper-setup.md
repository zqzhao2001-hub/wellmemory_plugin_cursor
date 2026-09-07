# 本地 Whisper 转写：接入说明

WellMemory 用本地 Whisper（在浏览器里跑 `transformers.js`）做视频转写。  
当前代码已经把整条管线搭好了，只差**模型权重 + transformers.js 库**这两块本地文件。

## 一次性安装

在仓库根目录执行：

```bash
bash scripts/fetch_whisper.sh
```

它会下载到 `src/vendor/`：

```
src/vendor/
├── transformers.min.js                 ~1.5 MB
├── onnx-runtime-web/*.wasm             ~10 MB
└── models/Xenova/
    ├── whisper-tiny/                    ~75 MB（英文用）
    └── whisper-base/                    ~145 MB（中文用）
```

下载总量约 **240 MB**，国内可能慢，可以挂代理或换镜像（脚本里 BASE 改成
`https://hf-mirror.com/Xenova/...`）。

## 启用真实模型

打开 `src/offscreen/whisper.js`，找到两处带 `★ 真实实现` 注释的地方：

1. `loadModel()` —— 取消注释那段 `const { pipeline, env } = ...`
2. `transcribeChunk()` —— 取消注释 `const out = await modelLoaded.pipe(...)`

然后删掉下面占位的"RMS 报告"那行。

```bash
chrome://extensions/ → WellMemory 卡片 → 重新加载
```

## 工作原理

1. 你在 dashboard 详情页点 **一键提取文稿**
2. background 找到对应的视频 tab（必须正打开），调 `chrome.tabCapture.getMediaStreamId`
3. background 创建 offscreen document（`src/offscreen/whisper.html`）
4. offscreen 用 `getUserMedia({chromeMediaSource:'tab'})` 接管音频流，**同时回放到扬声器**避免静音
5. 每 30 秒一段 16kHz Float32 音频 → Whisper → 文本片段
6. 每段实时通过 `chrome.runtime.sendMessage` 广播给 dashboard，并 append 到 record.content
7. 你按 **停止转写** 或视频播完 → background 调 `WHISPER_STOP` → offscreen flush 尾段 → 关闭

## 限制 / 注意

- **必须在原视频 tab 保持播放**。tabCapture 抓的是当前播放的音频，停了就没数据。
- **要 1:1 时间**：60 分钟视频要转写约 60 分钟（可以 2x 倍速）。WebGPU 启用时会快 2-3 倍。
- **第一次会下载/加载模型**：~150MB 进 IndexedDB 缓存，之后直接用。
- 模型是 `Xenova/whisper-*`，是 multilingual 版（中英文都能转）。我们根据 record 的标题判断语言来选模型大小。
- **不支持小红书 / 抖音**（它们的视频不在 https://*.bilibili.com / youtube.com 这种我们已经声明 host_permissions 的域里；要支持就在 manifest 加上）。
