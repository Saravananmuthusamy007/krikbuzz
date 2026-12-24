import http from 'http';
import { env, validateEnv } from './config/env.js';
import { createApp } from './app.js';
import { closePool, checkDatabaseHealth } from './database/pool.js';
import { runMigrations } from './database/migrate.js';
import { runSeed } from './database/seed.js';
import { MatchWebSocketHub } from './websocket/wsHub.js';
import { RedisPubSubAdapter } from './websocket/redisAdapter.js';
import { CommentaryWorker } from './ai/commentaryService.js';
import { CricketSimulator } from './simulator/simulatorService.js';
import { RealMatchSyncService } from './services/realMatchSyncService.js';
import { cricketApiService } from './services/cricketApiService.js';
import { createChatService } from './services/chatService.js';
import { logger } from './utils/logger.js';

async function bootstrap() {
  validateEnv();

  // Verify database & ensure schema + demo match seed exist
  await checkDatabaseHealth();
  await runMigrations();
  await runSeed();

  const redisAdapter = new RedisPubSubAdapter(env.redisUrl);
  const chatService = createChatService();
  const wsHub = new MatchWebSocketHub({ redisAdapter, chatService });
  await redisAdapter.connect((matchId, payload) => {
    wsHub.handleRemoteEvent(matchId, payload);
  });

  // Async background commentary worker (never blocks ball broadcast)
  const commentaryWorker = new CommentaryWorker({
    onCommentaryReady: (updatedBall) => {
      wsHub.broadcastEvent(updatedBall.matchId, {
        type: 'commentary',
        matchId: updatedBall.matchId,
        seq: updatedBall.seq,
        ballId: updatedBall.id,
        commentary: updatedBall.commentary,
        source: updatedBall.commentarySource,
      });
    },
  });

  // Single-instance simulator registry (prevents duplicate simulator loops)
  const simulators = new Map();
  const demoSimulator = new CricketSimulator({
    matchId: env.demoMatchId,
    intervalMs: env.simulatorIntervalMs,
    wsHub,
    commentaryWorker,
  });
  simulators.set(env.demoMatchId, demoSimulator);

  // Real-world CricketData.org sync service (independent from demo simulator)
  const realMatchSyncService = new RealMatchSyncService({
    apiService: cricketApiService,
    wsHub,
    pollIntervalMs: env.cricketApiPollIntervalMs,
  });

  const app = createApp({
    getSimulator: (id) => simulators.get(id) || null,
    getAllSimulators: () => Array.from(simulators.values()).map((s) => s.getStatus()),
    getWsHub: () => wsHub,
    realMatchSyncService,
    realMatchApiService: cricketApiService,
    chatService,
  });

  const server = http.createServer(app);
  wsHub.attach(server);

  server.listen(env.port, () => {
    logger.info(`Krikbuzz Live backend listening on http://localhost:${env.port}`);
    logger.info(`WebSocket endpoint ready at ws://localhost:${env.port}/ws?matchId=${env.demoMatchId}&since=<seq>`);

    if (env.simulatorEnabled) {
      demoSimulator.start();
    } else {
      logger.info('SIMULATOR_ENABLED=false — simulator not auto-started.');
    }
  });

  // Graceful shutdown
  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}. Shutting down gracefully...`);

    for (const sim of simulators.values()) {
      sim.stop();
    }
    realMatchSyncService.stopAll();
    commentaryWorker.stop();

    await wsHub.close();
    await redisAdapter.disconnect();

    await new Promise((resolve) => server.close(() => resolve()));
    await closePool();
    logger.info('Shutdown complete.');
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch(async (err) => {
  logger.error('Fatal startup error:', err.message);
  await closePool().catch(() => {});
  process.exit(1);
});
