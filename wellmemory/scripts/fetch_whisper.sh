#!/usr/bin/env bash
# 下载 transformers.js 与 Whisper 模型到本地（MV3 禁止远程代码加载）。
# 用法：bash scripts/fetch_whisper.sh
#
# 完成后目录大致：
#   src/vendor/transformers.min.js
#   src/vendor/onnx-runtime-web/*.wasm
#   src/vendor/models/Xenova/whisper-tiny/*
#   src/vendor/models/Xenova/whisper-base/*

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VENDOR="$ROOT/src/vendor"
mkdir -p "$VENDOR" "$VENDOR/onnx-runtime-web" "$VENDOR/models"

TRANSFORMERS_VERSION="2.17.2"
ORT_VERSION="1.17.1"

echo "→ 下载 @xenova/transformers v$TRANSFORMERS_VERSION"
curl -fL "https://cdn.jsdelivr.net/npm/@xenova/transformers@$TRANSFORMERS_VERSION/dist/transformers.min.js" \
  -o "$VENDOR/transformers.min.js"

echo "→ 下载 onnxruntime-web wasm 文件 v$ORT_VERSION"
for f in ort-wasm.wasm ort-wasm-simd.wasm ort-wasm-threaded.wasm ort-wasm-simd-threaded.wasm ort-wasm.mjs ort-wasm-simd.mjs ort-wasm-threaded.mjs ort-wasm-simd-threaded.mjs; do
  curl -fL "https://cdn.jsdelivr.net/npm/onnxruntime-web@$ORT_VERSION/dist/$f" \
    -o "$VENDOR/onnx-runtime-web/$f" || echo "  (跳过 $f)"
done

download_model () {
  local NAME=$1
  local TARGET="$VENDOR/models/Xenova/$NAME"
  mkdir -p "$TARGET/onnx"
  echo "→ 下载模型 Xenova/$NAME"
  local BASE="https://huggingface.co/Xenova/$NAME/resolve/main"
  for f in config.json generation_config.json preprocessor_config.json tokenizer.json tokenizer_config.json special_tokens_map.json; do
    curl -fL "$BASE/$f" -o "$TARGET/$f" || echo "  (跳过 $f)"
  done
  for f in encoder_model_quantized.onnx decoder_model_merged_quantized.onnx; do
    curl -fL "$BASE/onnx/$f" -o "$TARGET/onnx/$f"
  done
}

download_model whisper-tiny
download_model whisper-base

echo "✅ 完成。请重新加载扩展。"
