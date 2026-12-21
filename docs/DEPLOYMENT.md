# Deployment & Operations

## 1. Requirements

* Node.js **18+** (tested on 20.20.2)
* ~120 MB disk for dependencies
* No GPU required to *host*; the server is headless CPU-only
* Clients need a WebGL2-capable browser

## 2. Local run

```bash
cd infinite-heroes
npm install
npm start
# → http://localhost:3000
```

The database is created and migrated automatically at `data/infinite-heroes.db`.
To reset all accounts and progression, delete the `data/*.db*` files (WAL + SHM included).

## 3. Configuration

| Env var | Default | Notes |
|---|---|---|
| `PORT` | `3000` | HTTP + WebSocket |
| `HOST` | `0.0.0.0` | Bind address. Keep `0.0.0.0` in containers. |
| `IH_DB_PATH` | `data/infinite-heroes.db` | Use an absolute path in production |
| `IH_DATA_DIR` | `data/` | Created if missing |
| `IH_ALLOWED_ORIGINS` | *(unset = permissive)* | **Set this in production** to a comma-separated allowlist |

Example:

```bash
PORT=8080 \
IH_DB_PATH=/var/lib/infinite-heroes/prod.db \
IH_ALLOWED_ORIGINS=https://play.example.com \
NODE_ENV=production \
node server/index.js
```

## 4. Behind a reverse proxy

The client derives the WebSocket URL from `location`, so HTTPS pages automatically use
`wss://`. The proxy **must** upgrade `/ws`.

### nginx

```nginx
server {
  listen 443 ssl http2;
  server_name play.example.com;

  ssl_certificate     /etc/letsencrypt/live/play.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/play.example.com/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }

  # WebSocket upgrade
  location /ws {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade    $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host       $host;
    proxy_read_timeout 3600s;   # do not kill long-lived game sockets
    proxy_send_timeout 3600s;
  }
}
```

### Caddy (simpler, automatic TLS)

```
play.example.com {
  reverse_proxy 127.0.0.1:3000
}
```
Caddy handles WebSocket upgrades transparently.

> If you deploy behind a proxy, the per-IP rate limiter sees the proxy IP unless you
> enable `app.set('trust proxy', 1)` (add this in `server/index.js` for production).

## 5. Process supervision

### systemd

```ini
[Unit]
Description=Infinite Heroes game server
After=network.target

[Service]
Type=simple
User=games
WorkingDirectory=/opt/infinite-heroes
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=IH_DB_PATH=/var/lib/infinite-heroes/prod.db
Environment=IH_ALLOWED_ORIGINS=https://play.example.com
ExecStart=/usr/bin/node server/index.js
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

### Docker

```dockerfile
FROM node:20-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node", "server/index.js"]
```

```bash
docker build -t infinite-heroes .
docker run -d --name ih -p 3000:3000 -v ih-data:/app/data infinite-heroes
```

## 6. Health checks

`GET /api/health` returns liveness plus lobby/queue/room counts. Point your load balancer,
uptime monitor or orchestrator readiness probe at it.

```bash
curl -sf http://127.0.0.1:3000/api/health || systemctl restart infinite-heroes
```

The server also answers WebSocket pings every 30 s and terminates unresponsive sockets.

## 7. Backups

SQLite with WAL enabled supports hot backups:

```bash
sqlite3 /var/lib/infinite-heroes/prod.db ".backup '/backups/ih-$(date +%F).db'"
```

Schedule nightly, keep 14 days, and store off-host. Test a restore into a scratch
directory periodically.

## 8. Scaling path (design intent — not implemented)

The slice is intentionally single-process. The realistic evolution:

| Stage | Change |
|---|---|
| 1. Single node | Current design. One process, SQLite, in-memory lobbies. Fine for tens of concurrent players. |
| 2. Multi-core | Fork one Node process per CPU core behind `SO_REUSEPORT`; rooms are independent so this is nearly linear. |
| 3. Split game servers | Move `Room` into dedicated game-server processes with a room registry; gateway routes `/ws` by `roomId`. |
| 4. Shared state | Move lobbies + matchmaking queue to **Redis**; move persistence to **PostgreSQL**. |
| 5. Fleet | Container orchestrator, session-affinity routing, per-region deployment, object storage for logs, Prometheus metrics + Grafana. |

Prerequisites before stage 3+: remove in-memory lobby state, add a room-to-server registry,
and introduce snapshot delta compression + interest management to control bandwidth.

## 9. Security checklist before going public

- [ ] Set `IH_ALLOWED_ORIGINS` (do not ship permissive CORS).
- [ ] Enable `app.set('trust proxy', 1)` behind a proxy so rate limiting is per real IP.
- [ ] Terminate TLS at the proxy; never serve `/ws` over plain `ws://` publicly.
- [ ] Serve the DB from a private volume with restricted filesystem permissions.
- [ ] Add automated backups and verify a restore.
- [ ] Add a WAF / DDoS protection layer in front of the origin.
- [ ] Replace the in-memory per-IP limiter with a shared store (Redis) when running more than one instance.
- [ ] Rotate any secrets you add; none are required today.
- [ ] Review the `audit_log` table for suspicious patterns.
- [ ] Add account-level moderation tooling (ban fields exist; no admin UI yet).
