// Offscreen document：负责音频缓冲、重采样、调 Whisper 模型转写。
// 非 module 模式（Edge 兼容）。

(function () {
'use strict';

function pickModelFor(lang) {
  if (lang === 'zh') return { id: 'whisper-base', sizeMb: 145 };
  return { id: 'whisper-tiny', sizeMb: 75 };
}

const SAMPLE_RATE = 16000;
const CHUNK_SECONDS = 30;
const CHUNK_SAMPLES = SAMPLE_RATE * CHUNK_SECONDS;

let state = null;
// state shape:
// {
//   jobId, recordId, lang, model,
//   stream, audioCtx, srcNode, gainNode, processorNode,
//   buffer: Float32Array (16k 重采样后),
//   bufferLen: 已写入样本数,
//   chunks: [{ text, startSec }],
//   startedAt: number
// }

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 只处理发给 offscreen 的消息，其它一律放过
  if (msg?.type !== 'WHISPER_PING' && msg?.type !== 'WHISPER_INIT' && msg?.type !== 'WHISPER_STOP') {
    return false;
  }
  (async () => {
    try {
      if (msg?.type === 'WHISPER_PING') {
        sendResponse({ ok: true, ready: true });
        return;
      }
      if (msg?.type === 'WHISPER_INIT') {
        await startCapture(msg);
        sendResponse({ ok: true });
        return;
      }
      if (msg?.type === 'WHISPER_STOP') {
        const result = await stopCapture();
        sendResponse({ ok: true, fullText: result });
        return;
      }
    } catch (e) {
      console.error('[whisper offscreen]', e);
      sendResponse({ ok: false, error: String(e?.message || e) });
    }
  })();
  return true;
});

// 通知 background：offscreen 就绪
chrome.runtime.sendMessage({ type: 'WHISPER_OFFSCREEN_READY' }).catch(() => {});

function progress(payload) {
  chrome.runtime.sendMessage({
    type: 'WHISPER_TRANSCRIBE_PROGRESS',
    jobId: state?.jobId,
    recordId: state?.recordId,
    ...payload,
  }).catch(() => {});
}

async function startCapture({ jobId, streamId, lang, recordId, modelOverride }) {
  if (state) {
    throw new Error('already running');
  }
  const model = modelOverride || pickModelFor(lang);
  state = {
    jobId, recordId, lang, model,
    buffer: new Float32Array(CHUNK_SAMPLES * 4),
    bufferLen: 0,
    chunks: [],
    startedAt: Date.now(),
  };
  progress({ kind: 'status', msg: `正在加载模型 ${model.id} (~${model.sizeMb}MB)…` });

  // ---- 真实模型加载点（暂略，待 vendor 准备好）----
  await loadModel(model);
  progress({ kind: 'status', msg: '模型就绪，开始抓取音频…' });

  // 把 streamId 转成真正的 MediaStream
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId,
      },
    },
    video: false,
  });
  state.stream = stream;

  const audioCtx = new AudioContext({ sampleRate: SAMPLE_RATE });
  state.audioCtx = audioCtx;

  // 关键：要把抓到的流接回扬声器，否则 tabCapture 会让原 tab 静音
  const srcNode = audioCtx.createMediaStreamSource(stream);
  state.srcNode = srcNode;
  srcNode.connect(audioCtx.destination);

  // ScriptProcessorNode 已弃用，但 AudioWorklet 在 offscreen 里用比较绕；
  // 先用 SPN，buffersize=4096 ≈ 256ms，够用。
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  state.processorNode = processor;
  processor.onaudioprocess = (e) => {
    if (!state) return;
    const input = e.inputBuffer.getChannelData(0);
    appendSamples(input);
    while (state.bufferLen >= CHUNK_SAMPLES) {
      const slice = state.buffer.slice(0, CHUNK_SAMPLES);
      // 把剩余样本前移
      state.buffer.copyWithin(0, CHUNK_SAMPLES, state.bufferLen);
      state.bufferLen -= CHUNK_SAMPLES;
      handleChunk(slice).catch((err) => console.warn('chunk err', err));
    }
  };
  srcNode.connect(processor);
  processor.connect(audioCtx.destination);

  progress({ kind: 'status', msg: '抓取中（请保持视频在播放）…' });
}

function appendSamples(arr) {
  // SPN 给的是当前 audioCtx.sampleRate 的数据；我们用 SAMPLE_RATE 创建的 AudioContext
  // 所以已经是 16k 单通道，直接 append
  if (state.bufferLen + arr.length > state.buffer.length) {
    const next = new Float32Array(Math.max(state.buffer.length * 2, state.bufferLen + arr.length));
    next.set(state.buffer.subarray(0, state.bufferLen));
    state.buffer = next;
  }
  state.buffer.set(arr, state.bufferLen);
  state.bufferLen += arr.length;
}

async function handleChunk(samples) {
  const startSec = state.chunks.length * CHUNK_SECONDS;
  progress({ kind: 'status', msg: `转写 ${formatTime(startSec)}–${formatTime(startSec + CHUNK_SECONDS)}…` });
  const text = await transcribeChunk(samples, state.lang);
  state.chunks.push({ text, startSec });
  const stamped = `[${formatTime(startSec)}] ${text}`;
  progress({ kind: 'segment', text: stamped, startSec });
}

async function flushTail() {
  if (state.bufferLen >= SAMPLE_RATE * 2) {
    const slice = state.buffer.slice(0, state.bufferLen);
    const startSec = state.chunks.length * CHUNK_SECONDS;
    progress({ kind: 'status', msg: `转写尾段（${formatTime(startSec)}–end）…` });
    const text = await transcribeChunk(slice, state.lang);
    state.chunks.push({ text, startSec });
    progress({ kind: 'segment', text: `[${formatTime(startSec)}] ${text}`, startSec });
  }
  state.bufferLen = 0;
}

async function stopCapture() {
  if (!state) return '';
  try { await flushTail(); } catch (e) { console.warn(e); }
  try { state.processorNode?.disconnect(); } catch (e) {}
  try { state.srcNode?.disconnect(); } catch (e) {}
  try { state.audioCtx?.close(); } catch (e) {}
  try { state.stream?.getTracks().forEach((t) => t.stop()); } catch (e) {}
  const fullText = state.chunks
    .map((c) => `[${formatTime(c.startSec)}] ${c.text}`)
    .join('\n');
  state = null;
  return fullText;
}

function formatTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ────────────────────────────────────────────────────────────────────
// 模型相关：先放占位实现，让整条管线能跑起来（mock 出可读但无意义的文本）
// 真实接入步骤见 docs/whisper-setup.md（vendor 准备好后修改 loadModel/transcribeChunk）
// ────────────────────────────────────────────────────────────────────

let modelLoaded = null;

async function loadModel(model) {
  if (modelLoaded?.id === model.id) return modelLoaded;
  // ★ 真实实现：
  //   const { pipeline, env } = await import('../vendor/transformers.min.js');
  //   env.allowLocalModels = true;
  //   env.localModelPath = chrome.runtime.getURL('src/vendor/models/');
  //   modelLoaded = {
  //     id: model.id,
  //     pipe: await pipeline('automatic-speech-recognition', `Xenova/${model.id}`, {
  //       quantized: true,
  //     }),
  //   };
  modelLoaded = { id: model.id, pipe: null };
  await sleep(500); // 模拟加载
  return modelLoaded;
}

async function transcribeChunk(samples, lang) {
  // ★ 真实实现：
  //   const out = await modelLoaded.pipe(samples, {
  //     language: lang === 'zh' ? 'chinese' : 'english',
  //     task: 'transcribe',
  //     chunk_length_s: 30,
  //   });
  //   return (out.text || '').trim();
  // 占位：报告音频能量水平，让你能看到管线是通的
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / samples.length);
  const dur = (samples.length / SAMPLE_RATE).toFixed(1);
  return `（占位）${dur}s 音频已抓到，RMS=${rms.toFixed(4)}（待接入 Whisper 模型）`;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

})();
