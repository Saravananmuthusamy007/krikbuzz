import { WebSocket, WebSocketServer } from 'ws';
import { URL } from 'url';
import { ballRepository } from '../repositories/ballRepository.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { verifyWsTicket } from '../middleware/auth.js';
import { logger } from '../utils/logger.js';
import { randomUUID } from 'crypto';
import { SlidingWindowLimiter } from '../middleware/rateLimit.js';

const MAX_BUFFERED_BYTES = 2 * 1024 * 1024; // 2 MB backpressure cap
const MAX_TRACKED_SEQS = 2000;
const MAX_BUFFERED_EVENTS = 2000;
const HEARTBEAT_INTERVAL_MS = 25000;
const MAX_CHAT_TEXT_LENGTH = 500;
const MAX_CLIENT_MESSAGE_ID_LENGTH = 128;
export const ALLOWED_MATCH_REACTIONS = ['❤️','🔥','😍','👏','😂','😮','😢','🏏','💪','🙌','💯','😡'];

export function getCricketCelebration(ball) {
  if (!ball || typeof ball !== 'object') return null;
  if (Boolean(ball.isWicket)) {
    return {
      kind: 'wicket',
      title: 'WICKET!',
      emojis: ['😱', '😭', '💔', '🔥', '👏'],
    };
  }
  const batterRuns = Number(ball.batterRuns || 0);
  if (batterRuns === 6) {
    return {
      kind: 'six',
      title: 'SIX!',
      emojis: ['🚀', '🔥', '🤯', '💪', '🎆'],
    };
  }
  if (batterRuns === 4) {
    return {
      kind: 'four',
      title: 'FOUR!',
      emojis: ['🎉', '👏', '💥', '🔥'],
    };
  }
  return null;
}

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
    chatService = null,
    heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS,
  } = {}) {
    this.fetchBallsSince = fetchBallsSince;
    this.validateMatch = validateMatch;
    this.redisAdapter = redisAdapter;
    this.chatService = chatService;
    this.heartbeatIntervalMs = heartbeatIntervalMs;

    this.wss = null;
    this.heartbeatTimer = null;
    /** @type {Map<string, Set<object>>} */
    this.rooms = new Map();
    this.totalBroadcasts = 0;
    this.reactionLimiter = new SlidingWindowLimiter(10, 10000);
    this.celebratedDeliveries = new Set();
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
    if (ticket !== null) {
      user = verifyWsTicket(ticket);
      if (!user) {
        this.sendRaw(ws, {
          type: 'error',
          code: 'INVALID_TICKET',
          message: 'The WebSocket ticket is invalid or expired',
        });
        ws.close(1008, 'Invalid WebSocket ticket');
        return;
      }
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
    this.sendRaw(ws, {
      type: 'room_joined',
      payload: {
        matchId,
        onlineUsers: this.getRoomSize(matchId),
      },
    });
    if (user) {
      this.broadcastEvent(matchId, {
        type: 'user_joined',
        payload: { matchId, userId: user.id, senderName: user.name, onlineUsers: this.getRoomSize(matchId) },
      }, { excludeSubscriber: subscriber, buffer: false });
    }

    ws.on('pong', () => {
      subscriber.isAlive = true;
    });

    ws.on('message', (raw) => {
      this.handleClientMessage(ws, subscriber, raw).catch((err) => {
        logger.error('WebSocket client message error:', err.message);
        this.sendChatError(ws, {
          code: 'INVALID_EVENT',
          message: 'Unable to process that WebSocket event',
        });
      });
    });

    ws.on('close', () => {
      this.unregisterSubscriber(subscriber.matchId, subscriber);
      this.broadcastUserLeft(subscriber);
    });

    ws.on('error', () => {
      this.unregisterSubscriber(subscriber.matchId, subscriber);
      this.broadcastUserLeft(subscriber);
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

    await this.sendChatHistory(subscriber);
  }

  async sendChatHistory(subscriber) {
    if (!this.chatService || typeof this.chatService.getHistory !== 'function') {
      return;
    }

    try {
      const messages = await this.chatService.getHistory(subscriber.matchId, 50);
      this.sendRaw(subscriber.ws, {
        type: 'chat:history',
        payload: {
          matchId: subscriber.matchId,
          messages,
        },
      });
    } catch (err) {
      logger.error(
        `Chat history query failed for match=${subscriber.matchId}:`,
        err.message
      );
      this.sendChatError(subscriber.ws, {
        code: 'CHAT_HISTORY_FAILED',
        message: 'Chat history is temporarily unavailable',
      });
    }
  }

  async handleClientMessage(ws, subscriber, raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      this.sendChatError(ws, {
        code: 'INVALID_JSON',
        message: 'Messages must be valid JSON',
      });
      return;
    }

    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      this.sendChatError(ws, {
        code: 'INVALID_EVENT',
        message: 'A valid event type is required',
      });
      return;
    }

    if (msg.type === 'ping') {
      this.sendRaw(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    if (msg.type === 'chat:ping') {
      this.sendRaw(ws, {
        type: 'chat:pong',
        payload: { ts: Date.now() },
      });
      return;
    }

    if (msg.type === 'chat:send') {
      await this.handleChatSend(ws, subscriber, msg.payload);
      return;
    }

    if (msg.type === 'send_chat_message') {
      await this.handleChatSend(ws, subscriber, msg.payload);
      return;
    }

    if (msg.type === 'send_match_reaction') {
      await this.handleMatchReaction(ws, subscriber, msg.payload);
      return;
    }

    if (msg.type === 'join_match_room') {
      await this.handleJoinMatchRoom(ws, subscriber, msg.payload);
      return;
    }

    if (msg.type === 'leave_match_room') {
      await this.handleLeaveMatchRoom(ws, subscriber, msg.payload);
      return;
    }

    if (msg.type === 'chat:typing' || msg.type === 'chat:stop_typing') {
      this.handleChatTyping(ws, subscriber, msg);
      return;
    }

    if (msg.type === 'typing_start' || msg.type === 'typing_stop') {
      this.handleChatTyping(ws, subscriber, {
        type: msg.type === 'typing_start' ? 'chat:typing' : 'chat:stop_typing',
        payload: msg.payload,
      });
      return;
    }

    this.sendChatError(ws, {
      code: 'UNKNOWN_EVENT',
      message: `Unsupported WebSocket event: ${msg.type}`,
    });
  }

  async handleChatSend(ws, subscriber, payload) {
    if (!subscriber.user) {
      this.sendChatError(ws, {
        code: 'CHAT_AUTH_REQUIRED',
        message: 'Please log in to send a chat message',
      });
      return;
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      this.sendChatError(ws, {
        code: 'INVALID_CHAT_PAYLOAD',
        message: 'Chat payload is required',
      });
      return;
    }

    const clientMessageId = String(payload.clientMessageId || '').trim();
    const rawText = payload.text;
    if (
      !clientMessageId ||
      clientMessageId.length > MAX_CLIENT_MESSAGE_ID_LENGTH ||
      !/^[A-Za-z0-9_.:-]+$/.test(clientMessageId)
    ) {
      this.sendChatError(ws, {
        code: 'INVALID_CLIENT_MESSAGE_ID',
        message: 'A valid clientMessageId is required',
      });
      return;
    }

    if (typeof rawText !== 'string') {
      this.sendChatError(ws, {
        code: 'INVALID_CHAT_TEXT',
        message: 'Message text must be a string',
      });
      return;
    }

    const text = rawText
      .trim()
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ');

    if (!text) {
      this.sendChatError(ws, {
        code: 'EMPTY_CHAT_MESSAGE',
        message: 'Message cannot be empty',
      });
      return;
    }

    if (text.length > MAX_CHAT_TEXT_LENGTH) {
      this.sendChatError(ws, {
        code: 'CHAT_MESSAGE_TOO_LONG',
        message: 'Message must be 500 characters or fewer',
      });
      return;
    }

    if (!this.chatService) {
      this.sendChatError(ws, {
        code: 'CHAT_UNAVAILABLE',
        message: 'Chat service is temporarily unavailable',
      });
      return;
    }

    try {
      const message = await this.chatService.processMessage({
        matchId: subscriber.matchId,
        user: subscriber.user,
        clientMessageId,
        text,
      });

      this.sendRaw(ws, {
        type: 'chat:message_ack',
        payload: {
          id: message.id,
          clientMessageId,
          matchId: subscriber.matchId,
          createdAt: message.createdAt,
          duplicate: message.isDuplicate,
        },
      });

      if (!message.isDuplicate) {
        this.broadcastEvent(subscriber.matchId, {
          type: 'chat:new_message',
          payload: message,
        });
      }
    } catch (err) {
      const code = err.code || 'CHAT_SEND_FAILED';
      const message =
        code === 'CHAT_SEND_FAILED'
          ? 'Unable to send your message. Please try again.'
          : err.message;
      this.sendChatError(ws, {
        code,
        message,
        clientMessageId,
        retryAfterMs: err.retryAfterMs,
      });
    }
  }

  async handleMatchReaction(ws, subscriber, payload) {
    if (!subscriber.user) {
      this.sendReactionError(ws, 'REACTION_AUTH_REQUIRED', 'Please log in to send match reactions');
      return;
    }
    if (!subscriber.matchId) {
      this.sendReactionError(ws, 'REACTION_ROOM_REQUIRED', 'Join a match room before reacting');
      return;
    }
    if (!payload || typeof payload !== 'object') {
      this.sendReactionError(ws, 'INVALID_REACTION_PAYLOAD', 'Reaction payload is required');
      return;
    }
    const emoji = String(payload.emoji || '').trim();
    if (!ALLOWED_MATCH_REACTIONS.includes(emoji)) {
      this.sendReactionError(ws, 'INVALID_REACTION', 'Unsupported cricket reaction');
      return;
    }
    if (payload.matchId && String(payload.matchId) !== subscriber.matchId) {
      this.sendReactionError(ws, 'REACTION_WRONG_ROOM', 'Reaction is for a different match room');
      return;
    }

    const limit = this.reactionLimiter.check(`${subscriber.matchId}:${subscriber.user.id}`);
    if (!limit.allowed) {
      this.sendReactionError(ws, 'REACTION_RATE_LIMITED', 'Too many reactions. Please slow down.', Math.ceil(limit.retryAfterMs));
      return;
    }

    this.broadcastEvent(subscriber.matchId, {
      type: 'new_match_reaction',
      payload: {
        matchId: subscriber.matchId,
        emoji,
        userId: subscriber.user.id,
        timestamp: new Date().toISOString(),
        reactionId: randomUUID(),
      },
    });
  }

  sendReactionError(ws, code, message, retryAfterMs = null) {
    this.sendRaw(ws, {
      type: 'reaction_error',
      payload: { code, message, ...(retryAfterMs ? { retryAfterMs } : {}) },
    });
  }

  handleChatTyping(ws, subscriber, msg) {
    if (!subscriber.user) {
      this.sendChatError(ws, {
        code: 'CHAT_AUTH_REQUIRED',
        message: 'Please log in to use chat typing indicators',
      });
      return;
    }

    if (
      msg.payload !== undefined &&
      (!msg.payload || typeof msg.payload !== 'object' || Array.isArray(msg.payload))
    ) {
      this.sendChatError(ws, {
        code: 'INVALID_CHAT_PAYLOAD',
        message: 'Typing payload must be an object',
      });
      return;
    }

    const eventType = msg.type === 'chat:typing' ? 'chat:typing' : 'chat:stop_typing';
    this.broadcastEvent(
      subscriber.matchId,
      {
        type: eventType,
        payload: {
          matchId: subscriber.matchId,
          userId: subscriber.user.id,
          senderName: subscriber.user.name,
        },
      },
      { excludeSubscriber: subscriber, buffer: false }
    );
  }

  async handleJoinMatchRoom(ws, subscriber, payload) {
    const matchId = String(payload?.matchId || '').trim();
    if (!matchId) {
      this.sendChatError(ws, { code: 'INVALID_MATCH', message: 'matchId is required' });
      return;
    }
    if (!(await this.validateMatch(matchId))) {
      this.sendChatError(ws, { code: 'MATCH_NOT_FOUND', message: `Match "${matchId}" not found` });
      return;
    }

    if (subscriber.matchId !== matchId) {
      this.unregisterSubscriber(subscriber.matchId, subscriber);
      this.broadcastUserLeft(subscriber);
      subscriber.matchId = matchId;
      subscriber.mode = 'live';
      this.registerSubscriber(matchId, subscriber);
      if (subscriber.user) {
        this.broadcastEvent(matchId, {
          type: 'user_joined',
          payload: {
            matchId,
            userId: subscriber.user.id,
            senderName: subscriber.user.name,
            onlineUsers: this.getRoomSize(matchId),
          },
        }, { excludeSubscriber: subscriber, buffer: false });
      }
    }

    this.sendRaw(ws, {
      type: 'room_joined',
      payload: { matchId, onlineUsers: this.getRoomSize(matchId) },
    });
    await this.sendChatHistory(subscriber);
  }

  handleLeaveMatchRoom(ws, subscriber, payload) {
    const requestedMatchId = payload?.matchId ? String(payload.matchId) : subscriber.matchId;
    if (subscriber.matchId !== requestedMatchId) {
      this.sendChatError(ws, { code: 'NOT_IN_ROOM', message: 'You are not in that match room' });
      return;
    }
    this.unregisterSubscriber(subscriber.matchId, subscriber);
    this.broadcastUserLeft(subscriber);
    subscriber.matchId = '';
    this.sendRaw(ws, {
      type: 'room_left',
      payload: { matchId: requestedMatchId, onlineUsers: this.getRoomSize(requestedMatchId) },
    });
  }

  broadcastUserLeft(subscriber) {
    if (!subscriber.user || !subscriber.matchId) return;
    this.broadcastEvent(subscriber.matchId, {
      type: 'user_left',
      payload: {
        matchId: subscriber.matchId,
        userId: subscriber.user.id,
        senderName: subscriber.user.name,
        onlineUsers: this.getRoomSize(subscriber.matchId),
      },
    }, { buffer: false });
  }

  sendChatError(ws, { code, message, clientMessageId = null, retryAfterMs = null }) {
    this.sendRaw(ws, {
      type: 'chat:error',
      payload: {
        code,
        message,
        ...(clientMessageId ? { clientMessageId } : {}),
        ...(retryAfterMs ? { retryAfterMs } : {}),
      },
    });
  }

  registerSubscriber(matchId, subscriber) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    this.rooms.get(matchId).add(subscriber);
  }

  getRoomSize(matchId) {
    return this.rooms.get(matchId)?.size || 0;
  }

  bufferEvent(subscriber, eventPayload) {
    if (subscriber.buffer.length >= MAX_BUFFERED_EVENTS) {
      subscriber.buffer.shift();
    }
    subscriber.buffer.push(eventPayload);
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
          this.bufferEvent(subscriber, { type: 'ball', seq: Number(ball.seq), ball });
        } else {
          this.deliverBallToSubscriber(subscriber, ball, false);
        }
      }
    }

    if (!fromRedis && this.redisAdapter?.enabled) {
      this.redisAdapter.publish(matchId, { type: 'ball', ball });
    }

    this.broadcastCricketCelebration(matchId, ball, fromRedis);
  }

  broadcastCricketCelebration(matchId, ball, fromRedis = false) {
    const celebration = getCricketCelebration(ball);
    if (!celebration) return;

    const deliveryId = String(ball.id || ball.externalBallKey || `${ball.matchId}:${ball.seq}`);
    const dedupeKey = `${matchId}:${deliveryId}`;
    if (this.celebratedDeliveries.has(dedupeKey)) return;
    this.celebratedDeliveries.add(dedupeKey);
    if (this.celebratedDeliveries.size > 2000) {
      const oldest = this.celebratedDeliveries.values().next().value;
      this.celebratedDeliveries.delete(oldest);
    }

    this.broadcastEvent(
      matchId,
      {
        type: 'cricket_celebration',
        payload: {
          matchId,
          deliveryId,
          seq: Number(ball.seq),
          kind: celebration.kind,
          title: celebration.title,
          emojis: celebration.emojis,
        },
      },
      { fromRedis }
    );
  }

  broadcastEvent(
    matchId,
    eventPayload,
    { fromRedis = false, excludeSubscriber = null, buffer = true } = {}
  ) {
    const room = this.rooms.get(matchId);
    if (room) {
      for (const subscriber of room) {
        if (subscriber === excludeSubscriber) continue;
        if (subscriber.mode === 'buffering') {
          if (buffer) this.bufferEvent(subscriber, eventPayload);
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
