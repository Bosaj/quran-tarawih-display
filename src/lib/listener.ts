export const SAMPLE_RATE = 16000
const WINDOW = 8 * SAMPLE_RATE
const STEP = 1.5 * SAMPLE_RATE
/** Whisper invents words on silence, so a quiet window is never sent to it. */
const SILENCE_RMS = 0.004

function rms(a: Float32Array) {
  let sum = 0
  for (const v of a) sum += v * v
  return Math.sqrt(sum / Math.max(1, a.length))
}

/**
 * Keeps the last 8 seconds of sound and hands them over when the recogniser is free. The sound must wait here
 * and not in the queue of the recogniser's worker: on a computer that needs 3 seconds for a window, the worker
 * would go through that queue 1.5 seconds at a time, and the display would fall further and further behind.
 */
export class Listener {
  private readonly send: (audio: Float32Array) => void
  private readonly ring = new Float32Array(WINDOW)
  private filled = 0
  private fresh = 0
  private busy = true

  /** `send` gets a window of its own. Nothing is sent before the first call of `free`. */
  constructor(send: (audio: Float32Array) => void) {
    this.send = send
  }

  push(pcm: Float32Array) {
    if (pcm.length >= WINDOW) {
      this.ring.set(pcm.subarray(pcm.length - WINDOW))
      this.filled = WINDOW
    } else {
      this.ring.copyWithin(0, pcm.length)
      this.ring.set(pcm, WINDOW - pcm.length)
      this.filled = Math.min(WINDOW, this.filled + pcm.length)
    }
    this.fresh += pcm.length
    this.next()
  }

  /** The recogniser has nothing left to do. */
  free() {
    this.busy = false
    this.next()
  }

  private next() {
    if (this.busy || this.fresh < STEP) return
    this.fresh = 0
    const audio = this.ring.slice(WINDOW - this.filled)
    if (rms(audio) < SILENCE_RMS) return
    this.busy = true
    this.send(audio)
  }
}
