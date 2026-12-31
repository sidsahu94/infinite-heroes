#!/usr/bin/env bash
set -euo pipefail

# INFINITE HEROES — One-Command Oracle Cloud Always Free (Ubuntu 24.04) Setup
# Usage: sudo DOMAIN=play.example.com bash cloud/oracle/setup-vm.sh

DOMAIN="${DOMAIN:-}"
APP_DIR="/opt/infinite-heroes"
DB_DIR="/var/lib/infinite-heroes"
BACKUP_DIR="/var/backups/infinite-heroes"

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo DOMAIN=your-domain.com bash $0"
  exit 1
fi

apt-get update -y
apt-get install -y curl git sqlite3 caddy ufw

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

mkdir -p "$APP_DIR" "$DB_DIR" "$BACKUP_DIR"
cp -r . "$APP_DIR"
cd "$APP_DIR"
npm ci --omit=dev

if [ ! -f /etc/infinite-heroes.env ]; then
  SECRET=$(openssl rand -hex 32)
  ORIGIN_VAL="https://${DOMAIN:-localhost}"
  cat >/etc/infinite-heroes.env <<EOF
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
IH_TRUST_PROXY=1
IH_PAYMENT_MODE=sandbox
IH_DB_PATH=${DB_DIR}/prod.db
IH_RECEIPT_SECRET=${SECRET}
IH_ALLOWED_ORIGINS=${ORIGIN_VAL}
EOF
  chmod 600 /etc/infinite-heroes.env
fi

sed "s|/infinite-heroes|${APP_DIR}|g; s|User=ubuntu|User=root|g" \
  "$APP_DIR/cloud/oracle/systemd-infinite-heroes.service" >/etc/systemd/system/infinite-heroes.service

systemctl daemon-reload
systemctl enable --now infinite-heroes

if [ -n "$DOMAIN" ]; then
  sed "s|game.example.com|${DOMAIN}|g" "$APP_DIR/cloud/oracle/Caddyfile" >/etc/caddy/Caddyfile
  systemctl enable --now caddy
  systemctl reload caddy
fi

# Open HTTP/HTTPS for Caddy
ufw allow 80/tcp || true
ufw allow 443/tcp || true

# Nightly SQLite WAL hot backup cron (retains 14 days)
cat >/etc/cron.daily/infinite-heroes-backup <<EOF
#!/bin/sh
sqlite3 "${DB_DIR}/prod.db" ".backup '${BACKUP_DIR}/prod-\$(date +%F).db'"
find "${BACKUP_DIR}" -name 'prod-*.db' -mtime +14 -delete
EOF
chmod +x /etc/cron.daily/infinite-heroes-backup

echo "Infinite Heroes installed at ${APP_DIR}. Health: $(curl -sf http://127.0.0.1:3000/api/health || echo 'starting')"
