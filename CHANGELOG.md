# Changelog

All notable changes to this project are documented here. Format: [Keep a Changelog](https://keepachangelog.com/), versioning: [SemVer](https://semver.org/).

## [Unreleased]

## [0.5.2] - 2026-12-24
### Fixed
- **The display fell further and further behind on a computer that needs more than 1.5 seconds for a window.** The sound waited in the queue of the recogniser, which went through it 1.5 seconds at a time: at 3 seconds for a window, the display followed the imam at half his speed. The recogniser now always gets the latest 8 seconds. `npm run eval` did not show it, because it always gives the sound of the moment (#26).
- **Through an echo, the display could wait for the whole prayer** (#24). When nobody chose the place, Ar-Rahman was never found. The tracker now adds up what several windows say: each one leaves a few words that fit many verses, but only the true place goes on fitting. Ar-Rahman is found after 20 seconds.
- The next surah after Al-Fatiha, and the next Al-Fatiha itself, are recognised from several unclear windows in the same way.
- Two nearly identical verses could be taken for each other when the display had just started: 19:14 was shown as 19:32 (Warsh numbering). A long move is now compared with the whole text, not only with verses that share two words in a row.
- A sentence that returns in several surahs, such as "I ask you no reward for it", no longer decides the place by itself.

### Added
- **The technician's page says when the computer is too slow to follow the imam** (#21), and what to do. The message goes away when the computer keeps up again. The mosque screen never shows it.
- Before "Start listening", the page asks where the recitation begins, with a button that leads to the choice.
- Four harder recitations in `npm run eval`: the stories of the prophets in Ash-Shu'ara, three rak'ahs with short surahs, Maryam and Al-Qamar.

## [0.5.1] - 2026-12-23
### Fixed
- **One misheard word could send the display to another surah** (#22). At the end of Al-Mulk, through an echo, the display went from the last verse to 68:10 and stayed there. Now the further a move, the more words it takes: one word moves the display by 3 words at most, two words by 12, and neither can change surah. A move of more than 12 words must be heard twice in a row.
- Through an echo, the display followed too late when only two words of a window were recognised. Two words are now enough for a small step, in Al-Fatiha too.

### Added
- `EVAL_PLACE=1` measures the accuracy when the technician chose the surah and verse before the prayer. The README gives both, with an echo: choosing the place matters there (#24).

## [0.5.0] - 2026-12-23
### Added
- **A screen of its own** (#3): a TV, a mini PC or a Raspberry Pi shows the verse from a link that `npm run lan` prints. The computer with the microphone still does the listening. `rpi/setup-kiosk.sh` prepares a Raspberry Pi: it opens the display at each start, waits for the mosque computer, comes back after a crash, and keeps the screen on.
- Options in that link, and keys on the display: three themes (black, dark green, dark text on cream), text size from 80% to 150%, the mosque name, the language of the waiting message.
- A shift of 1 or 2 pixels a minute, so the headings do not mark an OLED or LED screen during long prayers.
- `EVAL_ROOM=mosque` measures the accuracy with a simulated echo, noise and a cheap microphone.
- CI now opens every page in a real browser and runs the Raspberry Pi scripts.

### Changed
- The pairing key of `npm run lan` is kept on the computer (`.lan-key`), so the mosque's screen connects again the next night. `npm run lan -- --new-key` replaces it.
- `npm run lan` leaves out networks that exist only inside the computer, and says so when its port is in use.

### Fixed
- **The display fell behind and skipped verses on ordinary laptops.** The recognition ran on the graphics chip whenever there was one, and an Intel chip needs 15 to 21 seconds for a window that its processor finishes in 1.4. It now always runs on the processor, which is also what the published accuracy was measured on.
- Served by `npm run lan`, the recognition was limited to one processor core (4 to 9 seconds for a window). It now uses several, as on the hosted site.
- The end of a long translation (52 verses in French) or of a long next ayah (36 verses) was hidden. The type now gets smaller until all of it shows.
- A display keeps trying when the network drops while it loads, instead of staying empty.

### Security
- The mosque network relay needs a pairing key and refuses pages from other sites (#17).

## [0.4.0] - 2026-11-01
### Added
- The app itself, replacing the scaffold's Python stub: a technician's page, a projector screen and a phone remote, in Arabic, French and English.
- Warsh and Hafs text and fonts from the King Fahd Complex, pinned by commit and SHA-256, checked in a test and cross-checked against independent copies (`npm run corpus:verify`).
- A tracker that follows the recitation, holds the verse when unsure, resolves repeated refrains to the next occurrence, goes to Al-Fatiha at each rak'ah and returns to the running place.
- Recognition on the device with Tarteel's Quran-trained Whisper (WebGPU or WebAssembly, offline after one download), or through the browser's speech service. A text-only demo needs no microphone.
- Large type fitted to the screen, with paging for very long ayat; translations in French and English, mapped onto the Warsh verse division; continue from last night; manual corrections; `npm run lan` for a phone remote.
- `npm run eval` measures the whole chain on real recitations.

### Changed
- CI now fails when tests or the build fail.

### Removed
- The Python timestamp stub, which matched no real audio.

## [0.1.0] - 2026-10-18
### Added
- Initial repository scaffold: README (with architecture, roadmap and an LLM-handoff section), LICENSE, .gitignore, CONTRIBUTING, issue/PR templates, and wiki pages.
