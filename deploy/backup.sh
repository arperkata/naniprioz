#!/usr/bin/env bash
# Daily backup of orders, settings, keys and photos. Keeps the last 14 copies on the server.
# Optional off-server copy: install rclone, run `rclone config` to add a remote (Backblaze B2, Google Drive...)
# and put RCLONE_REMOTE=myremote:naniprioz-backups in /etc/naniprioz.env
set -euo pipefail
[ -f /etc/naniprioz.env ] && set -a && . /etc/naniprioz.env && set +a
DEST=/var/backups/naniprioz
mkdir -p "$DEST"
FILE="$DEST/naniprioz-$(date +%F).tar.gz"
tar -czf "$FILE" -C /var/lib/naniprioz data uploads
chmod 600 "$FILE"
ls -1t "$DEST"/naniprioz-*.tar.gz | tail -n +15 | xargs -r rm -f
if [ -n "${RCLONE_REMOTE:-}" ] && command -v rclone >/dev/null; then rclone copy "$FILE" "$RCLONE_REMOTE" --quiet; fi
echo "backup ok: $FILE"
