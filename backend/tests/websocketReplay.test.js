import http from 'http';
import WebSocket from 'ws';
import { MatchWebSocketHub } from '../src/websocket/wsHub.js';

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
