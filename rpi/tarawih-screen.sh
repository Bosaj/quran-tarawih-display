#!/usr/bin/env bash
# Opens the mosque display full screen, and opens it again if the browser closes. Installed by setup-kiosk.sh.
set -u

CONFIG_DIR="$HOME/.config/tarawih"
LINK="$(head -n 1 "$CONFIG_DIR/screen-link")"
SERVER="${LINK%%/\?k=*}"
BROWSER="${CHROMIUM:-$(command -v chromium || command -v chromium-browser)}"
# more browser options, separated by spaces
read -r -a EXTRA <<<"${CHROMIUM_EXTRA:-}"

while true; do
  # The Pi often starts before the mosque computer. Without this wait it would show a browser error.
  until curl -fs -m 5 -o /dev/null "$SERVER/lan.json"; do sleep 3; done
  "$BROWSER" \
    --kiosk \
    --user-data-dir="$CONFIG_DIR/chromium" \
    --no-first-run \
    --noerrdialogs \
    --disable-infobars \
    --hide-crash-restore-bubble \
    --disable-features=Translate \
    --password-store=basic \
    "${EXTRA[@]}" \
    "$LINK"
  sleep 3
done
