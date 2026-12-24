import { describe, expect, it } from 'vitest'
import { Listener, SAMPLE_RATE } from './listener.ts'

/** A quarter of a second of sound, as the microphone gives it. Its level says when it was heard. */
const heardAt = (quarter: number) => new Float32Array(SAMPLE_RATE / 4).fill(1 + quarter)
const lastHeard = (audio: Float32Array) => audio.at(-1)! - 1

describe('handing the sound over to the recogniser', () => {
  const listening = () => {
    const sent: Float32Array[] = []
    return { sent, listener: new Listener((audio) => sent.push(audio)) }
  }

  it('waits for the model, then gives the last 8 seconds and not what came before', () => {
    const { sent, listener } = listening()
    for (let q = 0; q < 400; q++) listener.push(heardAt(q)) // 100 seconds: the model is being downloaded
    expect(sent).toHaveLength(0)
    listener.free()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toHaveLength(8 * SAMPLE_RATE)
    expect(lastHeard(sent[0]!)).toBe(399)
    expect(sent[0]![0]! - 1).toBe(368)
  })

  it('never falls behind the imam, however slow the computer is', () => {
    for (const seconds of [1, 3, 6, 17]) {
      const { sent, listener } = listening()
      listener.free()
      let done = Infinity
      for (let q = 0; q < 2400; q++) {
        const before = sent.length
        listener.push(heardAt(q))
        if (q >= done) {
          done = Infinity
          listener.free()
        }
        if (sent.length > before) {
          expect(sent.length).toBe(before + 1) // one at a time
          expect(lastHeard(sent.at(-1)!), `${seconds} s for a window`).toBe(q) // what is being said now
          done = q + seconds * 4
        }
      }
      // A window every 1.5 seconds, or as often as the computer can
      expect(sent.length).toBeGreaterThan(600 / Math.max(1.5, seconds) - 40)
    }
  })

  it('gives a new window only after 1.5 seconds of new sound', () => {
    const { sent, listener } = listening()
    listener.free()
    for (let q = 0; q < 6; q++) listener.push(heardAt(q))
    expect(sent).toHaveLength(1)
    listener.free()
    for (let q = 6; q < 11; q++) listener.push(heardAt(q))
    expect(sent).toHaveLength(1)
    listener.push(heardAt(11))
    expect(sent).toHaveLength(2)
  })

  it('does not send silence, on which the model invents words', () => {
    const { sent, listener } = listening()
    listener.free()
    for (let q = 0; q < 40; q++) listener.push(new Float32Array(SAMPLE_RATE / 4).fill(0.001))
    expect(sent).toHaveLength(0)
    listener.push(heardAt(0))
    for (let q = 1; q < 6; q++) listener.push(heardAt(q))
    expect(sent.length).toBeGreaterThan(0)
  })
})
