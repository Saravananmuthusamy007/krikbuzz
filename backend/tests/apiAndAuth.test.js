import { jest } from '@jest/globals';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { signAuthToken } from '../src/middleware/auth.js';
import { SlidingWindowLimiter } from '../src/middleware/rateLimit.js';
import { userRepository } from '../src/repositories/userRepository.js';
import { matchRepository } from '../src/repositories/matchRepository.js';
import { ballRepository } from '../src/repositories/ballRepository.js';
import { predictionRepository } from '../src/repositories/predictionRepository.js';
import { chatRepository } from '../src/repositories/chatRepository.js';

describe('REST API Contract, Auth, RBAC, Chat & Predictions', () => {
  let usersByEmail;
  let storedChat;
  let broadcastEvents;
  let app;
  let rateLimiter;

  const mockMatch = {
    id: 'demo',
    home_team: 'Mumbai Mavericks',
    away_team: 'Bengaluru Strikers',
    home_short: 'MUM',
    away_short: 'BLR',
    venue: 'Wankhede Stadium',
    format: 'T20',
    overs_per_innings: 20,
    status: 'live',
    batting_team: 'Mumbai Mavericks',
    bowling_team: 'Bengaluru Strikers',
    current_innings: 1,
    current_over: '0.3',
    total_runs: 10,
    total_wickets: 0,
    legal_balls: 3,
    match_cycle: 1,
    updated_at: new Date(),
  };

  beforeEach(async () => {
    usersByEmail = new Map();
    storedChat = [];
    broadcastEvents = [];
    rateLimiter = new SlidingWindowLimiter(5, 10000);

    jest.spyOn(userRepository, 'findByEmail').mockImplementation(async (email) => {
      return usersByEmail.get(email.toLowerCase()) || null;
    });
    jest.spyOn(userRepository, 'create').mockImplementation(async ({ name, email, passwordHash, role }) => {
      const user = {
        id: `user-${usersByEmail.size + 1}`,
        name,
        email: email.toLowerCase(),
        password_hash: passwordHash,
        role,
        created_at: new Date(),
      };
      usersByEmail.set(user.email, user);
      return user;
    });
    jest.spyOn(matchRepository, 'findById').mockImplementation(async (id) => (id === 'demo' ? mockMatch : null));
    jest.spyOn(matchRepository, 'findAll').mockResolvedValue([mockMatch]);
    jest.spyOn(ballRepository, 'getRecentBalls').mockResolvedValue([]);
    jest.spyOn(ballRepository, 'findSince').mockResolvedValue([]);
    jest.spyOn(ballRepository, 'findByCycle').mockResolvedValue([
      {
        id: 'b1',
        matchId: 'demo',
        seq: 1,
        matchCycle: 1,
        innings: 1,
        overNumber: 1,
        ballNumber: 1,
        batsman: 'Aarav Sharma',
        bowler: 'Mohit Siraj',
        batterRuns: 6,
        extraRuns: 0,
        totalRuns: 6,
        isWicket: false,
        isLegal: true,
      },
    ]);
    jest.spyOn(ballRepository, 'countOverBalls').mockImplementation(async (_m, _c, _i, over) => {
      return over === 1 ? { count: 3, legal_count: 3, total_runs: 10 } : { count: 0, legal_count: 0, total_runs: 0 };
    });
    jest.spyOn(predictionRepository, 'findResult').mockResolvedValue(null);
    jest.spyOn(predictionRepository, 'create').mockImplementation(async (p) => ({
      id: 'pred-1',
      user_id: p.userId,
      match_id: p.matchId,
      match_cycle: p.matchCycle,
      innings: p.innings,
      over_number: p.overNumber,
      bucket: p.bucket,
      points: 0,
      is_scored: false,
      created_at: new Date(),
    }));
    jest.spyOn(chatRepository, 'createMessage').mockImplementation(async (m) => {
      const saved = {
        id: `msg-${storedChat.length + 1}`,
        user_id: m.userId,
        match_id: m.matchId,
        message: m.message,
        moderation_status: m.moderationStatus,
        created_at: new Date(),
      };
      storedChat.push(saved);
      return saved;
    });
    jest.spyOn(chatRepository, 'logModerationEvent').mockResolvedValue(undefined);

    const mockSim = {
      getStatus: () => ({ matchId: 'demo', running: true, intervalMs: 3000, ticksGenerated: 5 }),
      tick: async () => ({ ball: { seq: 4, totalRuns: 4 } }),
      start: () => ({ matchId: 'demo', running: true }),
      stop: () => ({ matchId: 'demo', running: false }),
      restart: () => ({ matchId: 'demo', running: true }),
    };

    app = createApp({
      getSimulator: (id) => (id === 'demo' ? mockSim : null),
      getWsHub: () => ({
        broadcastEvent: (matchId, evt) => broadcastEvents.push({ matchId, evt }),
        getStats: () => ({ totalClients: 0, perMatch: {}, totalBroadcasts: 0 }),
      }),
      chatRateLimiter: rateLimiter,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('GET /api/health returns exact ok payload', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('signup forces fan role, rejects duplicates, and login works with hashed passwords', async () => {
    const signup = await request(app).post('/api/auth/signup').send({
      name: 'Fan One',
      email: 'fan@example.com',
      password: 'password123',
      role: 'admin', // Must be ignored!
    });

    expect(signup.status).toBe(201);
    expect(signup.body.token).toBeTruthy();
    expect(signup.body.user.role).toBe('fan');
    expect(signup.body.user.password_hash).toBeUndefined();

    const dup = await request(app).post('/api/auth/signup').send({
      name: 'Fan Dup',
      email: 'fan@example.com',
      password: 'password123',
    });
    expect(dup.status).toBe(409);

    const badPass = await request(app).post('/api/auth/login').send({
      email: 'fan@example.com',
      password: 'wrongpassword',
    });
    expect(badPass.status).toBe(401);

    const okLogin = await request(app).post('/api/auth/login').send({
      email: 'fan@example.com',
      password: 'password123',
    });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.token).toBeTruthy();
  });

  test('admin-only /simulate endpoint blocks fans and invalid JWTs', async () => {
    const unauth = await request(app).post('/api/matches/demo/simulate');
    expect(unauth.status).toBe(401);

    const badToken = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', 'Bearer not-a-real-jwt');
    expect(badToken.status).toBe(401);

    const fanToken = signAuthToken({ id: 'f1', email: 'fan@x.com', name: 'Fan', role: 'fan' });
    const fanAttempt = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanAttempt.status).toBe(403);

    const adminToken = signAuthToken({ id: 'a1', email: 'admin@x.com', name: 'Admin', role: 'admin' });
    const adminAttempt = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'tick' });
    expect(adminAttempt.status).toBe(200);
    expect(adminAttempt.body.ball).toBeTruthy();
  });

  test('predictions lock started overs and accept future overs', async () => {
    const fanToken = signAuthToken({ id: 'f1', email: 'fan@x.com', name: 'Fan', role: 'fan' });

    const locked = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(locked.status).toBe(409);

    const valid = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
    expect(valid.status).toBe(201);
    expect(valid.body.prediction.bucket).toBe('6-10');
  });

  test('chat blocks abusive messages with HTTP 422 and enforces 5 msg / 10s rate limit', async () => {
    const fanToken = signAuthToken({ id: 'f-chat', email: 'chat@x.com', name: 'Chatter', role: 'fan' });

    const blocked = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'fuck you idiot' });
    expect(blocked.status).toBe(422);
    expect(storedChat.length).toBe(0);
    expect(broadcastEvents.length).toBe(0);

    // 1 blocked counted toward rate limit -> next 4 succeed, 6th returns 429
    for (let i = 1; i <= 4; i += 1) {
      const ok = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Great shot number ${i}!` });
      expect(ok.status).toBe(201);
    }

    const tooMany = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'One more message too fast' });
    expect(tooMany.status).toBe(429);
  });

  test('POST /api/matches/demo/ask returns grounded answer', async () => {
    const res = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(res.status).toBe(200);
    expect(res.body.answer).toContain('Aarav Sharma');
    expect(res.body.grounded).toBe(true);
  });

  test('POST /api/matches/demo/ask accepts short greetings with a null conversation ID', async () => {
    const res = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Hi', conversationId: null });
    expect(res.status).toBe(200);
    expect(typeof res.body.answer).toBe('string');
    expect(res.body.answer.trim()).not.toBe('');
    expect(res.body.conversationId).toBeTruthy();
  });

  test('GET /api/matches/demo/balls returns exact { balls: [] } shape', async () => {
    const res = await request(app).get('/api/matches/demo/balls?since=0');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.balls)).toBe(true);
  });
});
