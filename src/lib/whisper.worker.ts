/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers'

/**
 * Runs Tarteel's Quran-trained Whisper (Apache-2.0) on this device, on one window of sound at a time: the page
 * keeps the sound and sends the latest seconds when this worker is free (listener.ts). Model files are cached by
 * the browser after the first download, so the app then works without internet.
 */

const MODEL = 'aaqibhabib/whisper-base-ar-quran-onnx'
/** Pinned, so a later change to that repository can't change what mosques run. */
const REVISION = 'fbf6820f87babc9ead58282a52c48c3577b50b77'
/** Eight seconds holds far fewer tokens than this. Past it the model is looping, and it can crash. */
const MAX_TOKENS = 96

env.allowLocalModels = false

type Transcriber = (audio: Float32Array, options: { max_new_tokens: number }) => Promise<{ text: string } | { text: string }[]>

let transcribe: Transcriber | null = null

/** Turn one window of sound into words. Always answers, so that the page sends the next one. */
async function hear(audio: Float32Array) {
  const started = performance.now()
  let text = ''
  try {
    const r = await transcribe!(audio, { max_new_tokens: MAX_TOKENS })
    text = (Array.isArray(r) ? r[0]?.text : r.text)?.trim() ?? ''
  } catch (err) {
    console.error(err)
  }
  postMessage({ type: 'done', text, ms: performance.now() - started })
}

async function init() {
  // Download progress across the model's files, weighted by their size
  const files = new Map<string, { loaded: number; total: number }>()
  const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status === 'progress' && p.file && p.total) {
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total })
      let loaded = 0
      let total = 0
      for (const f of files.values()) {
        loaded += f.loaded
        total += f.total
      }
      postMessage({ type: 'progress', progress: loaded / total })
    }
  }
  try {
    // On the processor, although WebGPU exists. On the graphics chip of an ordinary laptop (Intel), a window took
    // 15 to 21 seconds, against 1.4 on its processor, so whole verses went by unheard. This is also the exact
    // model that `npm run eval` measures.
    const options = { device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, revision: REVISION, progress_callback }
    transcribe = (await pipeline('automatic-speech-recognition', MODEL, options as unknown as Parameters<typeof pipeline>[2])) as unknown as Transcriber
    postMessage({ type: 'ready' })
  } catch (err) {
    console.warn('whisper failed', err)
    postMessage({ type: 'failed' })
  }
}

self.onmessage = (e: MessageEvent<{ type: 'init' } | { type: 'audio'; audio: Float32Array }>) => {
  if (e.data.type === 'init') void init()
  else void hear(e.data.audio)
}
