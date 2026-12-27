import http from 'http';
import WebSocket from 'ws';
import { MatchWebSocketHub } from '../src/websocket/wsHub.js';
import { signWsTicket } from '../src/middleware/auth.js';

function makeBall(seq, totalRuns = 1) {
  return {
    id: `ball-${seq}`,
    matchId: 'demo',
    seq,
    matchCycle: 1,
    innings: 1,
    over: Math.floor((seq - 1) / 6) + 1,
    overNumber: Math.floor((seq - 1) / 6) + 1,
    ball: ((seq - 1) % 6) + 1,
    ballNumber: ((seq - 1) % 6) + 1,
    battingTeam: 'Mumbai Mavericks',
    bowlingTeam: 'Bengaluru Strikers',
    batsman: 'Aarav Sharma',
    bowler: 'Mohit Siraj',
    batterRuns: totalRuns,
    extraRuns: 0,
    extraType: null,
    totalRuns,
    isWicket: false,
    isLegal: true,
    commentary: null,
    commentarySource: 'pending',
    createdAt: new Date().toISOString(),
  };
}

function collectUntilReplayDone(ws, expectedBallCount = null) {
  return new Promise((resolve, reject) => {
    const balls = [];
    let replayDone = false;
    const timeout = setTimeout(() => {
      resolve({ balls, replayDone, timedOut: true });
    }, 3000);

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') {
        balls.push(msg);
        if (expectedBallCount !== null && balls.length >= expectedBallCount) {
          clearTimeout(timeout);
          resolve({ balls, replayDone, timedOut: false });
        }
      } else if (msg.type === 'replay_complete') {
        replayDone = true;
        if (expectedBallCount === null) {
          clearTimeout(timeout);
          resolve({ balls, replayDone, timedOut: false });
        }
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

describe('WebSocket Hub — Live Broadcast, Replay, Race Safety & 50 Clients', () => {
  let server;
  let port;
  let hub;
  let store;
  let customFetchDelayMs;

  beforeEach(async () => {
    store = Array.from({ length: 10 }, (_, i) => makeBall(i + 1, i % 4));
    customFetchDelayMs = 0;

    hub = new MatchWebSocketHub({
      validateMatch: async (matchId) => matchId === 'demo',
      fetchBallsSince: async (_matchId, sinceSeq) => {
        if (customFetchDelayMs > 0) {
          await new Promise((r) => setTimeout(r, customFetchDelayMs));
        }
        return store.filter((b) => b.seq > sinceSeq);
      },
      heartbeatIntervalMs: 60000,
    });

    server = http.createServer();
    hub.attach(server);
    await new Promise((resolve) => server.listen(0, resolve));
    port = server.address().port;
  });

  afterEach(async () => {
    await hub.close();
    await new Promise((resolve) => server.close(resolve));
  });

  test('replays missed balls in strict ascending order with since=<seq>', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=4`);
    const result = await collectUntilReplayDone(ws);
    ws.close();

    expect(result.replayDone).toBe(true);
    expect(result.balls.map((b) => b.seq)).toEqual([5, 6, 7, 8, 9, 10]);
    expect(result.balls.every((b) => b.replay === true)).toBe(true);
  });

  test('buffering subscriber eliminates missed-ball race condition and duplicates', async () => {
    // Delay the historical DB fetch so live balls arrive while client is in buffering mode!
    customFetchDelayMs = 120;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=6`);
    const collectorPromise = collectUntilReplayDone(ws, 7);

    // Wait briefly so the server registers subscriber in buffering mode and starts DB query
    await new Promise((r) => setTimeout(r, 30));

    // Broadcast balls 10 (overlap duplicate!), 11, 12, 13 WHILE historical query is still running
    hub.broadcastBall('demo', makeBall(10, 4));
    hub.broadcastBall('demo', makeBall(11, 6));
    hub.broadcastBall('demo', makeBall(12, 1));
    hub.broadcastBall('demo', makeBall(13, 0));

    const result = await collectorPromise;
    ws.close();

    const seqs = result.balls.map((b) => b.seq);
    expect(seqs).toEqual([7, 8, 9, 10, 11, 12, 13]);
    expect(new Set(seqs).size).toBe(seqs.length); // Zero duplicates!
  });

  test('rejects invalid matchId cleanly', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=nonexistent&since=0`);
    const errors = [];
    await new Promise((resolve) => {
      ws.on('message', (raw) => errors.push(JSON.parse(raw.toString())));
      ws.on('close', (code) => {
        expect(code).toBe(1008);
        resolve();
      });
    });
    expect(errors.some((e) => e.code === 'MATCH_NOT_FOUND')).toBe(true);
  });

  test('broadcasts cricket celebrations once to the delivery match room only', async () => {
    hub.validateMatch = async (matchId) => matchId === 'demo' || matchId === 'other';

    const demoWs = new WebSocket('ws://127.0.0.1:' + port + '/ws?matchId=demo&since=0');
    const otherWs = new WebSocket('ws://127.0.0.1:' + port + '/ws?matchId=other&since=0');
    await Promise.all([
      collectUntilReplayDone(demoWs),
      collectUntilReplayDone(otherWs),
    ]);

    const demoCelebrations = [];
    const otherCelebrations = [];
    demoWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'cricket_celebration') demoCelebrations.push(msg);
    });
    otherWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'cricket_celebration') otherCelebrations.push(msg);
    });

    const six = makeBall(20, 6);
    hub.broadcastBall('demo', six);
    hub.broadcastBall('demo', six);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(demoCelebrations).toHaveLength(1);
    expect(demoCelebrations[0].payload.kind).toBe('six');
    expect(demoCelebrations[0].payload.title).toBe('SIX!');
    expect(otherCelebrations).toHaveLength(0);

    demoWs.close();
    otherWs.close();
  });

  test('accepts a valid short-lived ticket and rejects invalid ticket authentication', async () => {
    const validTicket = signWsTicket({
      id: 'fan-1',
      name: 'Fan One',
      role: 'fan',
    });
    const validWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(validTicket)}`
    );
    const connected = await new Promise((resolve, reject) => {
      validWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'connected') resolve(msg);
      });
      validWs.on('error', reject);
    });
    expect(connected.authenticated).toBe(true);
    validWs.close();

    const invalidWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=invalid-ticket`
    );
    const invalidResult = await new Promise((resolve) => {
      const errors = [];
      invalidWs.on('message', (raw) => errors.push(JSON.parse(raw.toString())));
      invalidWs.on('close', (code) => resolve({ code, errors }));
    });
    expect(invalidResult.code).toBe(1008);
    expect(invalidResult.errors.some((e) => e.code === 'INVALID_TICKET')).toBe(true);
  });

  test('broadcasts authenticated chat events only through the existing match room', async () => {
    const ticket = signWsTicket({ id: 'fan-1', name: 'Fan One', role: 'fan' });
    hub.chatService = {
      processMessage: async ({ matchId, user, clientMessageId, text }) => ({
        id: 'chat-1',
        clientMessageId,
        matchId,
        userId: user.id,
        senderName: user.name,
        text,
        createdAt: '2026-12-24T06:00:00.000Z',
      }),
    };

    const sender = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(ticket)}`
    );
    const receiver = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(ticket)}`
    );
    await Promise.all([collectUntilReplayDone(sender), collectUntilReplayDone(receiver)]);

    const ackPromise = new Promise((resolve) => {
      sender.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'chat:message_ack') resolve(msg);
      });
    });
    const receiverPromise = new Promise((resolve) => {
      receiver.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'chat:new_message') resolve(msg);
      });
    });

    sender.send(
      JSON.stringify({
        type: 'chat:send',
        payload: {
          clientMessageId: 'client-1',
          text: 'India needs 30 runs!',
        },
      })
    );

    const [ack, broadcast] = await Promise.all([ackPromise, receiverPromise]);
    expect(ack.payload.clientMessageId).toBe('client-1');
    expect(broadcast.payload.text).toBe('India needs 30 runs!');
    expect(broadcast.payload.userId).toBe('fan-1');

    sender.close();
    receiver.close();
  });

  test('isolates chat rooms across demo and real matches', async () => {
    hub.validateMatch = async (matchId) => matchId === 'demo' || matchId === 'cric_real';
    hub.chatService = {
      processMessage: async ({ matchId, user, clientMessageId, text }) => ({
        id: `chat-${matchId}`,
        clientMessageId,
        matchId,
        userId: user.id,
        senderName: user.name,
        text,
        createdAt: '2026-12-24T06:00:00.000Z',
      }),
    };
    const ticket = signWsTicket({ id: 'fan-1', name: 'Fan One', role: 'fan' });
    const sender = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(ticket)}`
    );
    const demoReceiver = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(ticket)}`
    );
    const realReceiver = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=cric_real&ticket=${encodeURIComponent(ticket)}`
    );
    await Promise.all([
      collectUntilReplayDone(sender),
      collectUntilReplayDone(demoReceiver),
      collectUntilReplayDone(realReceiver),
    ]);

    const demoMessagePromise = new Promise((resolve) => {
      demoReceiver.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'chat:new_message') resolve(msg);
      });
    });
    let realReceived = false;
    realReceiver.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'chat:new_message') realReceived = true;
    });

    sender.send(
      JSON.stringify({
        type: 'chat:send',
        payload: {
          clientMessageId: 'demo-client',
          text: 'Demo room only',
        },
      })
    );
    const demoMessage = await demoMessagePromise;
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(demoMessage.payload.matchId).toBe('demo');
    expect(realReceived).toBe(false);
    expect(hub.getStats().perMatch.demo).toBe(2);
    expect(hub.getStats().perMatch.cric_real).toBe(1);

    sender.close();
    demoReceiver.close();
    realReceiver.close();
  });

  test('sends latest chat history after replay and supports match switching', async () => {
    hub.validateMatch = async (matchId) => matchId === 'demo' || matchId === 'cric_real';
    hub.chatService = {
      getHistory: async (matchId) => [
        {
          id: `history-${matchId}`,
          clientMessageId: `client-${matchId}`,
          matchId,
          userId: 'fan-1',
          senderName: 'Fan One',
          text: `History for ${matchId}`,
          createdAt: '2026-12-24T06:00:00.000Z',
        },
      ],
    };
    const ticket = signWsTicket({ id: 'fan-1', name: 'Fan One', role: 'fan' });

    const demoWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(ticket)}`
    );
    const demoHistory = await new Promise((resolve) => {
      demoWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'chat:history') resolve(msg);
      });
    });
    expect(demoHistory.payload.messages[0].matchId).toBe('demo');
    demoWs.close();

    const realWs = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=cric_real&ticket=${encodeURIComponent(ticket)}`
    );
    const realHistory = await new Promise((resolve) => {
      realWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'chat:history') resolve(msg);
      });
    });
    expect(realHistory.payload.messages[0].matchId).toBe('cric_real');
    realWs.close();
  });

  test('broadcasts authenticated emoji reactions only in the same match room', async () => {
    const ticket = signWsTicket({ id: 'fan-reaction', name: 'Reaction Fan', role: 'fan' });
    const sender = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(ticket)}`
    );
    const receiver = new WebSocket(
      `ws://127.0.0.1:${port}/ws?matchId=demo&ticket=${encodeURIComponent(ticket)}`
    );

    await Promise.all([collectUntilReplayDone(sender), collectUntilReplayDone(receiver)]);

    const received = [];
    const allReceived = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Reaction was not received')), 3000);
      receiver.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'new_match_reaction') {
          received.push(msg);
          if (received.length === 2) {
            clearTimeout(timeout);
            resolve(received);
          }
        }
      });
    });

    sender.send(JSON.stringify({ type: 'send_match_reaction', payload: { matchId: 'demo', emoji: '🔥' } }));
    sender.send(JSON.stringify({ type: 'send_match_reaction', payload: { matchId: 'demo', emoji: '🔥' } }));

    const reactions = await allReceived;
    expect(reactions).toHaveLength(2);
    expect(reactions.every((reaction) =>
      reaction.payload.matchId === 'demo' &&
      reaction.payload.emoji === '🔥' &&
      reaction.payload.userId === 'fan-reaction' &&
      Boolean(reaction.payload.reactionId)
    )).toBe(true);

    sender.close();
    receiver.close();
  });

  test('fans out live deliveries to 50 simultaneous clients under 1 second with no loss', async () => {
    const clients = [];
    const promises = [];

    for (let i = 0; i < 50; i += 1) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo`);
      clients.push(ws);
      promises.push(
        new Promise((resolve) => {
          ws.on('message', (raw) => {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'replay_complete') resolve();
          });
        })
      );
    }

    await Promise.all(promises);
    expect(hub.getStats().totalClients).toBe(50);

    const received = clients.map(() => []);
    const allReceived = clients.map(
      (ws, idx) =>
        new Promise((resolve) => {
          ws.on('message', (raw) => {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'ball') {
              received[idx].push(msg.seq);
              if (received[idx].length === 3) resolve();
            }
          });
        })
    );

    const startedAt = Date.now();
    hub.broadcastBall('demo', makeBall(11, 4));
    hub.broadcastBall('demo', makeBall(12, 6));
    hub.broadcastBall('demo', makeBall(13, 1));

    await Promise.all(allReceived);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(1000);
    for (const seqList of received) {
      expect(seqList).toEqual([11, 12, 13]);
    }

    await Promise.all(
      clients.map(
        (ws) =>
          new Promise((resolve) => {
            if (ws.readyState === WebSocket.CLOSED) return resolve();
            ws.once('close', resolve);
            ws.close();
          })
      )
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(hub.getStats().totalClients).toBe(0);
  });
});
