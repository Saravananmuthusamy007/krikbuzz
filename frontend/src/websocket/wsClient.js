/**
 * Native Browser WebSocket client with:
 * - Automatic reconnection with exponential backoff
 * - Missed-ball replay using `since=<lastSeq>`
 * - Client-side seq deduplication guard
 * - Optional short-lived ticket authentication
 */
export function buildWsUrl(matchId, sinceSeq = null, ticket = null) {
  const configured = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '');
  let base;
  if (configured) {
    base = configured;
  } else {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${protocol}//${window.location.host}`;
  }

  const params = new URLSearchParams({ matchId });
  if (sinceSeq !== null && sinceSeq !== undefined && Number.isFinite(Number(sinceSeq))) {
    params.set('since', String(Math.max(0, Math.floor(Number(sinceSeq)))));
  }
  if (ticket) {
    params.set('ticket', ticket);
  }
  return `${base}/ws?${params.toString()}`;
}

export class MatchWebSocketClient {
  constructor({ matchId, initialSeq = 0, getTicket = null, onEvent, onStatusChange }) {
    this.matchId = matchId;
    this.lastSeq = Number(initialSeq) || 0;
    this.getTicket = getTicket;
    this.onEvent = onEvent;
    this.onStatusChange = onStatusChange;

    this.ws = null;
    this.closedManually = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.seenSeqs = new Set();
    this.pingTimer = null;
  }

  setLastSeq(seq) {
    const n = Number(seq);
    if (Number.isFinite(n) && n > this.lastSeq) {
      this.lastSeq = n;
    }
  }

  emitStatus(status, extra = {}) {
    if (this.onStatusChange) {
      this.onStatusChange({ status, lastSeq: this.lastSeq, attempts: this.reconnectAttempts, ...extra });
    }
  }

  sendEvent(type, payload = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify({ type, payload }));
      return true;
    } catch {
      return false;
    }
  }

  sendChat(text) {
    const clientMessageId =
      globalThis.crypto?.randomUUID?.() ||
      `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const sent = this.sendEvent('chat:send', {
      clientMessageId,
      text,
    });
    return sent ? clientMessageId : null;
  }

  sendTyping() {
    return this.sendEvent('chat:typing');
  }

  sendStopTyping() {
    return this.sendEvent('chat:stop_typing');
  }

  joinMatchRoom(matchId) {
    return this.sendEvent('join_match_room', { matchId });
  }

  leaveMatchRoom(matchId) {
    return this.sendEvent('leave_match_room', { matchId });
  }

  async connect() {
    if (this.closedManually) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.emitStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    let ticket = null;
    if (this.getTicket) {
      try {
        ticket = await this.getTicket();
      } catch {
        ticket = null;
      }
    }

    if (this.closedManually) return;

    const url = buildWsUrl(this.matchId, this.lastSeq, ticket);
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.emitStatus('replaying');
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'pong') return;

        if (msg.type === 'ball') {
          const seq = Number(msg.seq);
          if (this.seenSeqs.has(seq)) {
            return; // Deduplicate on client as second safety layer
          }
          this.seenSeqs.add(seq);
          if (seq > this.lastSeq) {
            this.lastSeq = seq;
          }
          if (this.seenSeqs.size > 3000) {
            const oldest = this.seenSeqs.values().next().value;
            this.seenSeqs.delete(oldest);
          }
        }

        if (msg.type === 'replay_complete') {
          if (Number(msg.lastSeq) > this.lastSeq) {
            this.lastSeq = Number(msg.lastSeq);
          }
          this.emitStatus('live');
        }

        if (this.onEvent) {
          this.onEvent(msg);
        }
      } catch {
        // Ignore non-JSON frames
      }
    };

    ws.onerror = () => {
      // onclose handles reconnection
    };

    ws.onclose = () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.closedManually) {
        this.emitStatus('offline');
        return;
      }
      this.scheduleReconnect();
    };
  }

  scheduleReconnect() {
    this.reconnectAttempts += 1;
    const delayMs = Math.min(1000 * Math.pow(1.6, this.reconnectAttempts - 1), 15000);
    this.emitStatus('reconnecting', { retryInMs: Math.round(delayMs) });
    this.reconnectTimer = setTimeout(() => this.connect(), delayMs);
  }

  disconnect() {
    this.closedManually = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnected');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
