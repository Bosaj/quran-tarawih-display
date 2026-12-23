#!/usr/bin/env bash
# Turns a Raspberry Pi (Raspberry Pi OS with desktop, Bookworm or later) into a screen for the mosque.
# The Pi only displays. The computer with the microphone runs `npm run lan` and prints the link to give here.
#
#   bash setup-kiosk.sh 'http://192.168.1.20:8787/?k=KEY#/screen?kiosk=1'
#
# Run it again with a new link to change the computer, the key or the options. To undo: bash setup-kiosk.sh --remove
set -euo pipefail

CONFIG_DIR="$HOME/.config/tarawih"
LAUNCHER="$HOME/.local/bin/tarawih-screen"
AUTOSTART="$HOME/.config/autostart/tarawih-screen.desktop"

if [ "$(id -u)" = 0 ]; then
  echo "Run this as the user who logs in to the desktop, without sudo." >&2
  exit 1
fi

if [ "${1:-}" = "--remove" ]; then
  rm -f "$AUTOSTART" "$LAUNCHER" "$CONFIG_DIR/screen-link"
  echo "Removed. Restart the Pi to get its normal desktop back."
  exit 0
fi

LINK="${1:-}"
if [[ ! "$LINK" =~ ^http://[^/[:space:]\"]+/\?k=[A-Za-z0-9_-]+#/screen(\?[^[:space:]\"]*)?$ ]]; then
  echo "Give the \"TV or Raspberry Pi\" link printed by 'npm run lan', between single quotes:" >&2
  echo "  bash setup-kiosk.sh 'http://192.168.1.20:8787/?k=KEY#/screen?kiosk=1'" >&2
  exit 1
fi

missing=()
command -v chromium >/dev/null || command -v chromium-browser >/dev/null || missing+=(chromium)
command -v curl >/dev/null || missing+=(curl)
if [ ${#missing[@]} -gt 0 ]; then
  echo "Installing ${missing[*]}..."
  sudo apt-get update
  sudo apt-get install -y "${missing[@]}"
fi

mkdir -p "$CONFIG_DIR" "$(dirname "$LAUNCHER")" "$(dirname "$AUTOSTART")"
# the link carries the pairing key, so only this user may read it
(umask 077 && printf '%s\n' "$LINK" >"$CONFIG_DIR/screen-link")
install -m 755 "$(dirname "${BASH_SOURCE[0]}")/tarawih-screen.sh" "$LAUNCHER"
cat >"$AUTOSTART" <<EOF
[Desktop Entry]
Type=Application
Name=Tarawih Display
Exec=$LAUNCHER
EOF

# The desktop turns the screen off after 10 minutes without a key or a mouse
if command -v raspi-config >/dev/null; then
  sudo raspi-config nonint do_blanking 1
else
  echo "raspi-config not found: turn screen blanking off yourself."
fi

echo "Done. Restart the Pi: it will open the display by itself once the mosque computer is on."
