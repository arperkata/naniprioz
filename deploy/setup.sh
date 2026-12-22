#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu 22.04/24.04 server (Hetzner, Hostinger VPS, DigitalOcean...).
# Run as root:   bash setup.sh yourdomain.com
# Safe to run again: it will not overwrite your data or settings.
set -euo pipefail

DOMAIN="${1:-}"
[ -n "$DOMAIN" ] || { echo "Usage: bash setup.sh yourdomain.com"; exit 1; }
[ "$(id -u)" = 0 ] || { echo "Run as root (sudo -i)."; exit 1; }
REPO="${REPO:-https://github.com/arperkata/naniprioz.git}"
NODE_MAJOR="${NODE_MAJOR:-22}"
APP=/opt/naniprioz
DATA=/var/lib/naniprioz
export DEBIAN_FRONTEND=noninteractive

echo "==> Updating the system"
apt-get update -y && apt-get upgrade -y
apt-get install -y curl git ufw fail2ban unattended-upgrades ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https openssl

echo "==> Installing Node.js $NODE_MAJOR"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi

echo "==> Installing Caddy"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y && apt-get install -y caddy
fi

echo "==> App user and code"
id naniprioz >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin naniprioz
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch --quiet origin main && git -C "$APP" reset --hard origin/main
else
  git clone "$REPO" "$APP"
fi
mkdir -p "$DATA/data" "$DATA/uploads" /var/backups/naniprioz /var/log/caddy
chown -R naniprioz:naniprioz "$DATA"
chown -R root:root "$APP"; chmod -R go-w "$APP"
chown caddy:caddy /var/log/caddy 2>/dev/null || true

echo "==> Settings file /etc/naniprioz.env"
NEWPASS=""
if [ ! -f /etc/naniprioz.env ]; then
  NEWPASS="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
  cat > /etc/naniprioz.env <<ENV
PORT=3000
HOST=127.0.0.1
DATA_DIR=$DATA/data
UPLOADS_DIR=$DATA/uploads
SITE_URL=https://$DOMAIN
COOKIE_SECURE=1
# Set to 1 only if the domain is proxied by Cloudflare (orange cloud):
TRUST_CLOUDFLARE=0
ADMIN_PASSWORD=$NEWPASS
# Order emails (fill in, then: systemctl restart naniprioz)
#SMTP_HOST=smtp-relay.brevo.com
#SMTP_PORT=587
#SMTP_USER=
#SMTP_PASS=
#SMTP_FROM="naniprioz <orders@$DOMAIN>"
# Optional off-server backup (see deploy/backup.sh):
#RCLONE_REMOTE=
ENV
  chmod 600 /etc/naniprioz.env
fi

echo "==> Service and daily backup"
install -m 644 "$APP/deploy/naniprioz.service" /etc/systemd/system/naniprioz.service
install -m 755 "$APP/deploy/backup.sh" /usr/local/bin/naniprioz-backup
install -m 755 "$APP/deploy/update.sh" /usr/local/bin/naniprioz-update
cat > /etc/systemd/system/naniprioz-backup.service <<'UNIT'
[Unit]
Description=naniprioz daily backup
[Service]
Type=oneshot
ExecStart=/usr/local/bin/naniprioz-backup
UNIT
cat > /etc/systemd/system/naniprioz-backup.timer <<'UNIT'
[Unit]
Description=naniprioz daily backup
[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now naniprioz naniprioz-backup.timer
for i in $(seq 1 20); do [ -f "$DATA/data/auth.json" ] && break; sleep 1; done
# the first-run password is stored hashed now, so remove it from the settings file
sed -i '/^ADMIN_PASSWORD=/d' /etc/naniprioz.env

echo "==> Caddy (HTTPS)"
sed "s/DOMAIN_HERE/$DOMAIN/g" "$APP/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl enable --now caddy
systemctl reload caddy || systemctl restart caddy

echo "==> Firewall"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo
echo "=========================================================="
echo " Done. Open https://$DOMAIN  (admin: https://$DOMAIN/admin)"
if [ -n "$NEWPASS" ]; then
  echo " Admin password (shown once, change it in Admin > Account):"
  echo "   $NEWPASS"
fi
echo " If the page does not load yet, check that the DNS A record for"
echo " $DOMAIN and www.$DOMAIN points to this server's IP address."
echo " Logs:    journalctl -u naniprioz -f"
echo " Update:  naniprioz-update"
echo " Backup:  naniprioz-backup   (runs daily at 03:30)"
echo "=========================================================="
