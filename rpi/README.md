# A screen of its own: TV, Raspberry Pi or mini PC

The verse can be on a screen that is not plugged into the technician's computer. That computer listens to the imam, and the screen only displays.

```
sound system → technician's computer (microphone, model, npm run lan) → mosque network → Raspberry Pi → TV
```

The microphone has to be on the technician's computer. Browsers allow a microphone on `localhost`, not on a page opened from another device over `http`. Recognition on the Pi itself has not been tested, and a Pi 4 is probably too slow for it.

## 1. On the technician's computer

```bash
npm ci
```

```bash
npm run build
```

```bash
npm run lan
```

It prints one link for each use: **Technician**, **Phone remote**, **TV or Raspberry Pi**. Open the technician's link on that same computer.

The links carry a pairing key, made on that computer and kept in `.lan-key`. It stays the same each night, so the screen connects again by itself. Anyone who has a link can control the screen: if one gets out, run `npm run lan -- --new-key` and set the screen and the phones up again.

Ask the router to always give this computer the same address. If the address changes, the screen needs the new link.

## 2. On the Raspberry Pi

You need Raspberry Pi OS **with desktop**, Bookworm or later, with automatic login (its default). Copy the `rpi` folder to the Pi, then run this with your own link:

```bash
bash rpi/setup-kiosk.sh 'http://192.168.1.20:8787/?k=KEY#/screen?kiosk=1'
```

It installs Chromium if it is missing, opens the display at each start, and turns screen blanking off. Restart the Pi. If the computer is not on yet, the Pi waits for it.

To change the link or an option, run it again. To remove it: `bash rpi/setup-kiosk.sh --remove`.

**A smart TV or another computer** needs no installation: open the same link in its browser, and turn off its sleep mode.

## Options

Add them at the end of the link, for example `#/screen?kiosk=1&theme=emerald&scale=120`.

| Option | Values | |
|---|---|---|
| `kiosk=1` | | Hides the pointer from the start, and waits in Arabic |
| `theme` | `oled` (black, default), `emerald` (dark green), `mushaf` (dark text on cream) | |
| `scale` | `80` to `150`, default `100` | Size of the verse and the headings. Short verses get larger. Long ones turn pages sooner. |
| `lang` | `ar`, `fr`, `en` | Language of the waiting message |
| `mosque` | text | Mosque name until the technician's page sends one |
| `burnin=0` | | Stops the small shift, 1 or 2 pixels a minute, that protects OLED and LED screens |

With a keyboard on the screen: `T` theme, `+` and `-` size, `F` full screen, `B` hide or show, arrows for the previous and next ayah.

## What has been tested

The link, the options, the setup script and the start-up script are checked in CI on Ubuntu with Chrome. **They have not been run on a real Raspberry Pi yet.** Try it a few days before you need it.
