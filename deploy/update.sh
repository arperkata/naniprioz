#!/usr/bin/env bash
# Pull the newest code from GitHub and restart the shop. Your data is not touched.
set -euo pipefail
cd /opt/naniprioz
git fetch --quiet origin main
git reset --hard origin/main
systemctl restart naniprioz
sleep 2
systemctl is-active naniprioz
