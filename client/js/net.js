/**
 * INFINITE HEROES: Client networking
 * -----------------------------------
 * HTTP for auth/profile, WebSocket for real-time gameplay. Handles:
 *  - session token persistence
 *  - auto-reconnect with exponential backoff
 *  - latency measurement (ping/pong)
 *  - typed event dispatch to subscribers
 *
 * The client NEVER sends damage or rewards: only input/actions.
 */

export class Net {
  constructor() {
    this.token = localStorage.getItem('ih_token') || null;
    this.ws = null;
    this.handlers = new Map();
    this.connected = false;
    this.latency = 0;
    this.seq = 0;
    this.reconnectAttempts = 0;
    this.shouldReconnect = true;
    this.pingTimer = null;
    this.onStatusChange = null;
  }

  /* ------------------------------ HTTP ------------------------------ */

  async api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(path, { ...opts, headers });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
    if (!res.ok) {
      if (res.status === 401 && this.token && !String(path).startsWith('/api/auth/')) {
        this.emit('session_invalid', { code: 401 });
      }
      const err = new Error(body?.message || `Request failed (${res.status})`);
      err.code = body?.error;
      err.status = res.status;
      throw err;
    }
    return body;
  }

  async login(username, password) {
    const data = await this.api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    this.setToken(data.token);
    return data.profile;
  }

  async register(username, password, email) {
    const data = await this.api('/api/auth/register', { method: 'POST', body: JSON.stringify({ username, password, email: email || undefined }) });
    this.setToken(data.token);
    return data.profile;
  }

  async guestLogin() {
    const data = await this.api('/api/auth/guest', { method: 'POST' });
    this.setToken(data.token);
    return data.profile;
  }

  setToken(token) {
    this.token = token;
    if (token) {
      this.shouldReconnect = true;
      localStorage.setItem('ih_token', token);
    } else {
      localStorage.removeItem('ih_token');
    }
  }

  logout() {
    this.shouldReconnect = false;
    this.disconnect();
    this.setToken(null);
    localStorage.removeItem('ih_profile');
  }

  /* ---------------------------- WebSocket ---------------------------- */

  connect() {
    if (!this.token) return Promise.reject(new Error('Not authenticated'));
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const url = `${proto}://${location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;
      const timeout = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('Connection timed out')); }, 10000);

      ws.onopen = () => {
        clearTimeout(timeout);
        ws.send(JSON.stringify({ type: 'auth', token: this.token }));
        this.connected = true;
        this.reconnectAttempts = 0;
        this.startPing();
        this.onStatusChange?.(true);
        resolve();
      };

      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === 'pong') {
          this.latency = Date.now() - msg.t;
          return;
        }
        this.emit(msg.type, msg);
        this.emit('*', msg);
      };

      ws.onclose = (ev) => {
        clearTimeout(timeout);
        this.connected = false;
        this.stopPing();
        this.onStatusChange?.(false);
        if (ev.code === 4001 || ev.code === 4002) {
          // unauthorized or replaced session: don't spin
          this.emit('session_invalid', { code: ev.code });
          reject(new Error('Session invalid'));
          return;
        }
        reject(new Error('Socket closed'));
        if (this.shouldReconnect && this.token) this.scheduleReconnect();
      };

      ws.onerror = () => { this.emit('socket_error', {}); };
    });
  }

  scheduleReconnect() {
    this.reconnectAttempts++;
    const baseDelay = Math.min(12000, 800 * Math.pow(1.8, this.reconnectAttempts));
    const jitter = baseDelay * (0.8 + Math.random() * 0.4);
    const delay = Math.round(jitter);
    this.emit('reconnecting', { attempt: this.reconnectAttempts, delay });
    setTimeout(() => {
      if (!this.shouldReconnect) return;
      this.connect().catch(() => {});
    }, delay);
  }

  disconnect() {
    this.stopPing();
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch {} this.ws = null; }
    this.connected = false;
  }

  startPing() {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) this.send('ping', { t: Date.now() });
    }, 3000);
  }

  stopPing() { if (this.pingTimer) clearInterval(this.pingTimer); this.pingTimer = null; }

  send(type, data = {}) {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type, ...data }));
    return true;
  }

  sendInput(input) {
    this.seq++;
    return this.send('input', { input, seq: this.seq });
  }

  sendAction(action) { return this.send('action', { action }); }

  /* ---------------------------- events ---------------------------- */

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }

  emit(type, payload) {
    const set = this.handlers.get(type);
    if (set) for (const fn of set) { try { fn(payload); } catch (e) { console.error(`[net] handler error for ${type}`, e); } }
  }
}

export default Net;
