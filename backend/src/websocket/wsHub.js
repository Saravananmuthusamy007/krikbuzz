import { WebSocket, WebSocketServer } from 'ws';
import { URL } from 'url';
import { ballRepository } from '../repositories/ballRepository.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { verifyWsTicket } from '../middleware/auth.js';
import { logger } from '../utils/logger.js';

const MAX_BUFFERED_BYTES = 2 * 1024 * 1024; // 2 MB backpressure cap
const MAX_TRACKED_SEQS = 2000;
const HEARTBEAT_INTERVAL_MS = 25000;

/**
 * Native WebSocket Hub (ws package — NO Socket.IO).
 * Endpoint: /ws?matchId=<id>&since=<seq>
 *
 * Implements the buffering-subscriber pattern to eliminate missed-ball
 * race conditions during client reconnection and replay:
 *   1. Register client in 'buffering' mode BEFORE fetching DB history.
 *   2. Incoming live ball events are queued in client.buffer.
 *   3. Fetch historical balls with seq > since in ascending order.
 *   4. Send historical balls in order and track delivered seqs.
 *   5. Flush buffered live balls in ascending seq order, deduplicating by seq.
 *   6. Switch client mode to 'live'.
 */
export class MatchWebSocketHub {
  constructor({
    fetchBallsSince = (matchId, sinceSeq) => ballRepository.findSince(matchId, sinceSeq, 1000),
    validateMatch = async (matchId) => Boolean(await matchRepository.findById(matchId)),
    redisAdapter = null,
    heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS,
  } = {}) {
    this.fetchBallsSince = fetchBallsSince;
    this.validateMatch = validateMatch;
    this.redisAdapter = redisAdapter;
    this.heartbeatIntervalMs = heartbeatIntervalMs;

    this.wss = null;
    this.heartbeatTimer = null;
    /** @type {Map<string, Set<object>>} */
    this.rooms = new Map();
    this.totalBroadcasts = 0;
  }

  attach(server) {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

    server.on('upgrade', (req, socket, head) => {
      try {
        const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        if (parsed.pathname !== '/ws') {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
          socket.destroy();
          return;
        }

        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.wss.emit('connection', ws, req, parsed);
        });
      } catch {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
      }
    });

    this.wss.on('connection', (ws, _req, parsedUrl) => {
      this.handleConnection(ws, parsedUrl).catch((err) => {
        logger.error('WebSocket connection handler error:', err.message);
        try {
          ws.close(1011, 'Internal server error');
        } catch {
          // ignore
        }
      });
    });

    this.heartbeatTimer = setInterval(() => this.runHeartbeat(), this.heartbeatIntervalMs);
    if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();

    logger.info('WebSocket server attached at /ws?matchId=<id>&since=<seq>');
    return this;
  }

  async handleConnection(ws, parsedUrl) {
    const matchId = (parsedUrl.searchParams.get('matchId') || '').trim();
    const sinceParam = parsedUrl.searchParams.get('since');
    const ticket = parsedUrl.searchParams.get('ticket');

    if (!matchId) {
      this.sendRaw(ws, { type: 'error', code: 'INVALID_MATCH', message: 'matchId query parameter is required' });
      ws.close(1008, 'matchId required');
      return;
    }

    const matchExists = await this.validateMatch(matchId);
    if (!matchExists) {
      this.sendRaw(ws, { type: 'error', code: 'MATCH_NOT_FOUND', message: `Match "${matchId}" not found` });
      ws.close(1008, 'Match not found');
      return;
    }

    // Optional short-lived ticket auth (never accepts long-lived JWT in query string)
    let user = null;
    if (ticket) {
      user = verifyWsTicket(ticket);
    }

    const hasSince = sinceParam !== null && sinceParam !== '';
    let sinceSeq = null;
    if (hasSince) {
      const parsedSince = Number(sinceParam);
      if (!Number.isFinite(parsedSince) || parsedSince < 0) {
        this.sendRaw(ws, { type: 'error', code: 'INVALID_SINCE', message: 'since must be a non-negative integer' });
        ws.close(1008, 'Invalid since parameter');
        return;
      }
      sinceSeq = Math.floor(parsedSince);
    }

    const subscriber = {
      ws,
      matchId,
      user,
      mode: 'buffering',
      buffer: [],
      deliveredSeqs: new Set(),
      lastDeliveredSeq: sinceSeq ?? 0,
      isAlive: true,
    };

    // STEP 1: Register BEFORE querying historical balls (prevents gap race condition!)
    this.registerSubscriber(matchId, subscriber);

    ws.on('pong', () => {
      subscriber.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === 'ping') {
          this.sendRaw(ws, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    ws.on('close', () => {
      this.unregisterSubscriber(matchId, subscriber);
    });

    ws.on('error', () => {
      this.unregisterSubscriber(matchId, subscriber);
    });

    this.sendRaw(ws, {
      type: 'connected',
      matchId,
      since: sinceSeq,
      authenticated: Boolean(user),
      serverTime: new Date().toISOString(),
    });

    // STEP 2: Replay missed deliveries if `since` was provided
    if (sinceSeq !== null) {
      try {
        const missedBalls = await this.fetchBallsSince(matchId, sinceSeq);
        missedBalls.sort((a, b) => Number(a.seq) - Number(b.seq));

        for (const ball of missedBalls) {
          if (ws.readyState !== WebSocket.OPEN) break;
          this.deliverBallToSubscriber(subscriber, ball, true);
        }
      } catch (err) {
        logger.error(`Replay query failed for match=${matchId} since=${sinceSeq}:`, err.message);
        this.sendRaw(ws, {
          type: 'error',
          code: 'REPLAY_FAILED',
          message: 'Failed to replay missed balls',
        });
      }
    }

    // STEP 3: Flush any live events buffered during replay in strict seq order
    while (subscriber.buffer.length > 0 && ws.readyState === WebSocket.OPEN) {
      const pending = subscriber.buffer.splice(0, subscriber.buffer.length);
      const ballEvents = pending
        .filter((item) => item.type === 'ball')
        .sort((a, b) => Number(a.seq) - Number(b.seq));
      const otherEvents = pending.filter((item) => item.type !== 'ball');

      for (const evt of ballEvents) {
        this.deliverBallToSubscriber(subscriber, evt.ball, false);
      }
      for (const evt of otherEvents) {
        this.sendRaw(ws, evt);
      }
    }

    // STEP 4: Switch to live streaming mode
    subscriber.mode = 'live';
    this.sendRaw(ws, {
      type: 'replay_complete',
      matchId,
      lastSeq: subscriber.lastDeliveredSeq,
    });
  }

  registerSubscriber(matchId, subscriber) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    this.rooms.get(matchId).add(subscriber);
  }

  unregisterSubscriber(matchId, subscriber) {
    const room = this.rooms.get(matchId);
    if (!room) return;
    room.delete(subscriber);
    if (room.size === 0) {
      this.rooms.delete(matchId);
    }
  }

  deliverBallToSubscriber(subscriber, ball, isReplay = false) {
    const seq = Number(ball.seq);
    if (!Number.isFinite(seq)) return false;

    // Deduplicate by seq
    if (subscriber.deliveredSeqs.has(seq) || seq <= subscriber.lastDeliveredSeq && subscriber.deliveredSeqs.size > 0) {
      return false;
    }

    const payload = {
      type: 'ball',
      seq,
      replay: isReplay,
      ball: {
        id: ball.id,
        matchId: ball.matchId,
        seq,
        matchCycle: ball.matchCycle,
        innings: Number(ball.innings),
        over: Number(ball.over ?? ball.overNumber),
        overNumber: Number(ball.overNumber ?? ball.over),
        ball: Number(ball.ball ?? ball.ballNumber),
        ballNumber: Number(ball.ballNumber ?? ball.ball),
        battingTeam: ball.battingTeam,
        bowlingTeam: ball.bowlingTeam,
        batsman: ball.batsman,
        nonStriker: ball.nonStriker,
        bowler: ball.bowler,
        batterRuns: Number(ball.batterRuns),
        extraRuns: Number(ball.extraRuns),
        extraType: ball.extraType,
        totalRuns: Number(ball.totalRuns),
        isWicket: Boolean(ball.isWicket),
        wicketType: ball.wicketType,
        dismissedBatter: ball.dismissedBatter,
        isLegal: Boolean(ball.isLegal),
        commentary: ball.commentary,
        commentarySource: ball.commentarySource,
        createdAt: ball.createdAt,
      },
    };

    const sent = this.sendRaw(subscriber.ws, payload);
    if (sent) {
      subscriber.deliveredSeqs.add(seq);
      if (seq > subscriber.lastDeliveredSeq) {
        subscriber.lastDeliveredSeq = seq;
      }
      // Keep dedupe set memory bounded
      if (subscriber.deliveredSeqs.size > MAX_TRACKED_SEQS) {
        const oldest = subscriber.deliveredSeqs.values().next().value;
        subscriber.deliveredSeqs.delete(oldest);
      }
    }
    return sent;
  }

  sendRaw(ws, payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      logger.warn('Closing slow WebSocket client due to backpressure overflow.');
      try {
        ws.close(1013, 'Backpressure exceeded');
      } catch {
        // ignore
      }
      return false;
    }
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  broadcastBall(matchId, ball, { fromRedis = false } = {}) {
    this.totalBroadcasts += 1;
    const room = this.rooms.get(matchId);
    if (room) {
      for (const subscriber of room) {
        if (subscriber.mode === 'buffering') {
          subscriber.buffer.push({ type: 'ball', seq: Number(ball.seq), ball });
        } else {
          this.deliverBallToSubscriber(subscriber, ball, false);
        }
      }
    }

    if (!fromRedis && this.redisAdapter?.enabled) {
      this.redisAdapter.publish(matchId, { type: 'ball', ball });
    }
  }

  broadcastEvent(matchId, eventPayload, { fromRedis = false } = {}) {
    const room = this.rooms.get(matchId);
    if (room) {
      for (const subscriber of room) {
        if (subscriber.mode === 'buffering') {
          subscriber.buffer.push(eventPayload);
        } else {
          this.sendRaw(subscriber.ws, eventPayload);
        }
      }
    }

    if (!fromRedis && this.redisAdapter?.enabled) {
      this.redisAdapter.publish(matchId, eventPayload);
    }
  }

  handleRemoteEvent(matchId, payload) {
    if (!payload) return;
    if (payload.type === 'ball' && payload.ball) {
      this.broadcastBall(matchId, payload.ball, { fromRedis: true });
    } else {
      this.broadcastEvent(matchId, payload, { fromRedis: true });
    }
  }

  runHeartbeat() {
    for (const [matchId, room] of this.rooms.entries()) {
      for (const subscriber of room) {
        if (!subscriber.isAlive) {
          logger.debug(`Terminating stale WS client in match=${matchId}`);
          this.unregisterSubscriber(matchId, subscriber);
          try {
            subscriber.ws.terminate();
          } catch {
            // ignore
          }
          continue;
        }
        subscriber.isAlive = false;
        try {
          if (subscriber.ws.readyState === WebSocket.OPEN) {
            subscriber.ws.ping();
          }
        } catch {
          this.unregisterSubscriber(matchId, subscriber);
        }
      }
    }
  }

  getStats() {
    const perMatch = {};
    let totalClients = 0;
    for (const [matchId, room] of this.rooms.entries()) {
      perMatch[matchId] = room.size;
      totalClients += room.size;
    }
    return {
      totalClients,
      perMatch,
      totalBroadcasts: this.totalBroadcasts,
      redisEnabled: Boolean(this.redisAdapter?.enabled),
    };
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    for (const room of this.rooms.values()) {
      for (const subscriber of room) {
        try {
          subscriber.ws.close(1001, 'Server shutting down');
        } catch {
          // ignore
        }
      }
    }
    this.rooms.clear();

    if (this.wss) {
      await new Promise((resolve) => this.wss.close(() => resolve()));
      this.wss = null;
    }
  }
}
