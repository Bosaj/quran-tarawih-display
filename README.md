# شاشة التراويح · Tarawih Display

**Live:** <https://tarawih-display.vercel.app>

> Shows the verse the imam is reciting, live on the mosque TV or projector during Tarawih. Warsh and Hafs. No server, no account, and it works offline after one download.

**Author:** Oussama Elhadji (`@Bosaj`) <oussousselhadji@gmail.com>.

<p align="center">
  <img src="docs/screen-warsh.webp" alt="Projector screen: Surah Al-Mulk, ayah 3, in Warsh script, large on black, with the words reached so far brighter" width="760" />
</p>
<p align="center">
  <img src="docs/panel.webp" alt="Technician's page: live preview, follow status, manual controls, riwaya and listening options" width="500" />
  <img src="docs/screen-translation.webp" alt="Screen with the French translation and the next ayah under the verse" width="500" />
</p>

---

## Why

During Tarawih the congregation can't see which verse the imam is reciting. A screen that follows him helps people follow along, especially those learning, non-Arabic speakers and the hard of hearing. It is almost absent in Morocco, and most existing trackers assume Hafs, while Morocco reads **Warsh**.

## Set it up in the mosque

1. Plug a laptop into the mosque's sound system (line in or a microphone near a speaker) and into the projector or TV.
2. Open the app in Chrome or Edge, and choose the riwaya and **On this computer**. The first time, it downloads the model (100–160 MB, which took about 4 minutes in testing). Do this before the prayer: after that it works offline.
3. Press **Open the display screen**, drag that window to the projector and press `F` for full screen.
4. Press **Start listening** before the prayer. Choose **Continue from the last place** to pick up from last night, or **Choose surah and ayah**. **Detect automatically** works too, but in a hall with an echo it can take long, or never find the place.
   **The screen is far from the laptop?** A TV or a Raspberry Pi on the same network can show it instead: see [`rpi/README.md`](rpi/README.md).
5. Keep someone near the laptop. Arrow keys or the on-screen buttons correct the verse, `B` hides the screen.

Try it first with **Demo**, which needs no microphone.

## What it does

| | |
|---|---|
| **Warsh and Hafs** | Each with its own text, verse division and font from the King Fahd Complex. Warsh is the default. |
| **Follows the imam** | Finds the place from what it hears, moves ayah by ayah, and shows which words were reached. |
| **Holds when unsure** | A wrong verse on a mosque screen is worse than a late one, so on noise or doubt the verse stays. The further a move, the more words it takes. |
| **Knows the prayer** | Al-Fatiha opens each rak'ah, then it returns to where the imam stopped. Takbir, "سمع الله لمن حمده" and "آمين" are ignored. Repeated refrains go to the next occurrence. |
| **Projector screen** | The verse as large as it fits, at any resolution. The longest ayah (2:282) turns pages as the imam reaches them. The display stays awake and hides the mouse pointer. |
| **Technician control** | Previous and next ayah, pause following, hide the screen, show any ayah. A manual correction always wins. |
| **Phone remote** | `npm run lan` serves the app on the mosque's network, with a remote at `/#/remote`. Open the links it prints: they carry a pairing key, and a device without it can't control the screen. Checked with separate browser contexts (`e2e/lan.mjs`), not yet on a physical phone. |
| **A screen of its own** | A TV, a mini PC or a Raspberry Pi shows the verse from another link of `npm run lan`. Three themes, text size for the back rows, and a small shift that protects OLED and LED screens. [How to set it up](rpi/README.md). Not yet run on a real Raspberry Pi. |
| **Translation** | Optional French (Hamidullah) or English (Saheeh International). They follow the Kufi count, and Warsh verses are mapped to the Kufi verses they overlap. |
| **Ramadan** | Remembers the running place each night for the next. |
| **Three languages** | Arabic (RTL), French, English on the technician's page. |

## Two ways to listen

| | On this computer | Browser speech recognition |
|---|---|---|
| Recogniser | Tarteel's Quran-trained Whisper, in the browser | Chrome or Edge's speech service |
| Internet | First download only | Always |
| Audio | Never leaves the device | Sent to the browser's service |
| Download | 100–160 MB, once | None |
| Tested | On real recitation (below) | Not yet tested on real recitation |

## How accurate is it?

Measured with `npm run eval`: real recitations from [EveryAyah](https://everyayah.com) go through the Quran Whisper model into the tracker, with an 8-second window every 2 seconds, and the result is compared with the true position at each step.

| Recitation | Length | On the right verse | Within one verse | Wrong | Median lag |
|---|---|---|---|---|---|
| Warsh, Ibrahim Al-Dosary: Al-Mulk | 8:39 | 79.8% | 100% | 0% | 0 words |
| Warsh, Yassin Al-Jazaery: Al-Baqarah 1–25 | 8:09 | 81.8% | 100% | 0% | 1 word |
| Warsh, Ibrahim Al-Dosary: two rak'ahs, with Al-Fatiha before Al-Baqarah 100–110 and 111–118 | 12:36 | 86.0% | 100% | 0% | 0 words |
| Hafs, Mishary Alafasy: Al-Mulk | 7:23 | 82.4% | 100% | 0% | 0 words |
| Hafs, Mahmoud Al-Husary: Ar-Rahman 1–40 | 8:13 | 71.3% | 100% | 0% | 0 words |

"On the right verse" is limited by the reference: the true position inside a verse is estimated from its length, and the display naturally changes a moment after a verse begins. A step of the 8-second window took about 1.6 s on a laptop CPU in Node. Ar-Rahman's verses are very short, and its opening took 64 s to lock: the tracker waits rather than guess among repeated words.

`e2e/mic.mjs` checks the same chain in a real browser: a Warsh recitation played into Chromium's microphone goes through the AudioWorklet, the Web Worker and the model on WebAssembly, and the display window follows it. On the same laptop in Chromium, a window takes about 1.4 s with several processor cores and 4 to 9 s with one, which is too slow to follow the imam.

**A mosque, rehearsed on one computer:** the same script, with an echo of 2 seconds, noise and a poor microphone added to Al-Mulk, and the display and the phone connected over the network as separate devices. The display took 102 s to show its first verse, 67:3, then showed every verse in order from there, and the phone could hide it and show it again.

The same simulated hall, measured with `EVAL_ROOM=mosque npm run eval`:

| Recitation, with echo | First verse shown after | On the right verse | Within one verse | Wrong | Median lag |
|---|---|---|---|---|---|
| Warsh, Ibrahim Al-Dosary: Al-Mulk | 30 s | 75.2% | 100% | 0% | 1 word |
| Warsh, Yassin Al-Jazaery: Al-Baqarah 1–25 | 20 s | 77.1% | 100% | 0% | 2 words |
| Warsh, Ibrahim Al-Dosary: two rak'ahs | 12 s | 81.7% | 95.8% | 4.2% | 1 word |
| Hafs, Mishary Alafasy: Al-Mulk | 16 s | 77.7% | 100% | 0% | 0 words |
| Hafs, Mahmoud Al-Husary: Ar-Rahman 1–40 | never: the display stayed empty | – | – | – | – |

**Choose the surah and verse before the prayer.** These are the same recordings, with the echo, when the technician did so (`EVAL_PLACE=1`):

| Recitation, with echo, place chosen | First verse shown after | On the right verse | Within one verse | Wrong | Median lag |
|---|---|---|---|---|---|
| Warsh, Ibrahim Al-Dosary: Al-Mulk | 6 s | 75.6% | 100% | 0% | 1 word |
| Warsh, Yassin Al-Jazaery: Al-Baqarah 1–25 | 20 s | 77.1% | 100% | 0% | 2 words |
| Warsh, Ibrahim Al-Dosary: two rak'ahs | 12 s | 82.9% | 97.8% | 2.2% | 1 word |
| Hafs, Mishary Alafasy: Al-Mulk | 10 s | 77.5% | 100% | 0% | 0 words |
| Hafs, Mahmoud Al-Husary: Ar-Rahman 1–40 | 62 s | 61.3% | 98.6% | 1.4% | 1 word |

Without that choice, through the echo, Ar-Rahman was never found: too few of its words are recognised, and its refrain is the same in 31 verses, so the display stayed empty rather than guess. What is still wrong in the two rak'ahs is waiting, not jumping. The display stayed on the second verse of Al-Fatiha for 18 seconds too long. When the place was not chosen, it also stayed on the last one for 27 seconds after the imam had begun Al-Baqarah; when it was chosen, for 7 ([#24](https://github.com/Bosaj/quran-tarawih-display/issues/24)).

Before v0.5.1 one misheard word could send the display to another surah ([#22](https://github.com/Bosaj/quran-tarawih-display/issues/22)). Now the further a move, the more words it takes, and a move of more than 12 words must be heard twice in a row. Still, keep someone at the laptop: the arrow keys bring the right verse back.

**What this does not show:** the recordings are from a studio, and the echo is calculated. A real imam in a mosque, with a congregation and a cheap microphone, has not been tested yet. Please try it before relying on it, and report what happens.

## The text

The accuracy of the text is not negotiable, so:

- The Warsh (v10) and Hafs (v18) text and fonts are the [King Fahd Complex](https://qurancomplex.gov.sa)'s developer release, through [a mirror](https://github.com/thetruetruth/quran-data-kfgqpc) pinned to one commit. Surrounding spaces are the only thing removed.
- A test fails if the SHA-256 of the text changes (`src/lib/corpus-hashes.json`).
- `npm run corpus:verify` compares it with independent copies, on letters only:
  - **Warsh:** identical to the [quran-api](https://github.com/fawazahmed0/quran-api) Warsh edition in all 114 surahs (77,427 words).
  - **Hafs:** identical to [Tanzil](https://tanzil.net)'s Uthmani text in 6,234 of 6,236 verses. The other two (12:39, 12:41) are the same word يا صاحبي, written with a different seat for the alif.
- The matching forms used to compare what was heard are never shown.

The printed Mushaf remains the reference. If you find an error, please open an issue.

## Architecture

```
microphone → AudioWorklet → Web Worker (Quran Whisper, onnxruntime-web)
                                     ↓ words heard in the last 8 seconds
                       src/lib/tracker.ts: places them in the text
                                     ↓ ayah + word
technician's page (src/lib/engine.ts) → BroadcastChannel / LAN WebSocket → display windows, phone remote
```

```
src/lib/normalize.ts   spelling-tolerant word forms, used only for matching
src/lib/corpus.ts      text → word index, ayah boundaries, word pairs for searching
src/lib/tracker.ts     the matcher: follow, hold, Al-Fatiha, refrains, repeats
src/lib/recognizers.ts local model, browser speech, demo
src/lib/whisper.worker.ts  the model, on the processor (WebAssembly, several cores)
src/lib/engine.ts      recogniser → tracker → screen state, manual corrections
src/lib/link.ts        keeps the windows and remotes in step
src/lib/kiosk.ts       options of a display link: theme, size, protection of the screen
src/components/        the fitted, paged verse and the screen
src/pages/             Control (technician), Screen (projector), Remote (phone)
tools/                 build-corpus, verify-corpus, eval, lan-server
rpi/                   a Raspberry Pi as the mosque's screen: setup and start-up scripts
e2e/                   flow.mjs (pages), lan.mjs (phone), kiosk.mjs (separate screen), pi.mjs (Pi scripts),
                       mic.mjs (real browser microphone, by hand: it needs a recording)
```

## Getting started

Node 24.

```bash
npm install
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run lan
```

`npm run eval` needs `ffmpeg` and downloads recitations to a temp folder, never into the repo. `npm run corpus` rebuilds the data from its pinned sources.

## Roadmap

- [x] v0.1 — match a recorded recitation to ayat — [#1](https://github.com/Bosaj/quran-tarawih-display/issues/1)
- [x] v0.2 — live microphone and current-ayah resolution — [#2](https://github.com/Bosaj/quran-tarawih-display/issues/2)
- [x] v0.3 — full-screen display — [#9](https://github.com/Bosaj/quran-tarawih-display/issues/9)
- [x] v0.4 — Warsh and Hafs, translation, continue from last night, phone remote — [#4](https://github.com/Bosaj/quran-tarawih-display/issues/4), [#10](https://github.com/Bosaj/quran-tarawih-display/issues/10), [#11](https://github.com/Bosaj/quran-tarawih-display/issues/11)
- [x] v0.5 — a screen of its own: TV or Raspberry Pi — [#3](https://github.com/Bosaj/quran-tarawih-display/issues/3)
- [ ] Test in a real mosque during prayer, and tune on what it shows
- [ ] Run it on a real Raspberry Pi and on a physical phone

---

## For LLM agents & contributors continuing this project

- Read `src/lib/tracker.ts` first: its top comment states the rules. Never trade "holds when unsure" for speed.
- Change the tracker with `npm run eval` open: transcripts are cached, so re-scoring takes seconds. Add a scenario for any failure you find.
- Never edit `public/data/*.json` by hand. Change `tools/build-corpus.mjs`, rerun it, and rerun `npm run corpus:verify`.
- Scoring is by word position, because EveryAyah numbers files by the Kufi count while Warsh verses end elsewhere.
- Follow Conventional Commits (see `CONTRIBUTING.md`). Never commit secrets or recitation audio.

## Credits

- Text and fonts: [King Fahd Glorious Qur'an Printing Complex](https://qurancomplex.gov.sa).
- Verification text: [Tanzil Project](https://tanzil.net), used verbatim. Keep the source visible and link to tanzil.net so that people can follow its text changes.
- Recognition model: [tarteel-ai/whisper-base-ar-quran](https://huggingface.co/tarteel-ai/whisper-base-ar-quran) (Apache-2.0), ONNX build by [aaqibhabib](https://huggingface.co/aaqibhabib/whisper-base-ar-quran-onnx), pinned to one revision.
- Translations: Muhammad Hamidullah (French) and Saheeh International (English), through [AlQuran Cloud](https://alquran.cloud).
- Test recitations: [EveryAyah](https://everyayah.com), not redistributed.

## 📄 License
**Proprietary Cultural & Non-Commercial Educational License** — All Rights Reserved © 2026 Oussama Elhadji (`@Bosaj`) <[oussousselhadji@gmail.com](mailto:oussousselhadji@gmail.com)>.

Free for personal learning and mosque worship. Commercial resale, monetization, and sublicensing are strictly prohibited. See [LICENSE](LICENSE) for full terms. The Qur'an text, fonts, translations and model above remain under their own terms.
