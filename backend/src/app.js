import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createMatchRouter } from './routes/matchRoutes.js';
import { createAdminRouter } from './routes/adminRoutes.js';
import { createRealMatchRouter } from './routes/realMatchRoutes.js';
import { createMatchController } from './controllers/matchController.js';
import { createChatController } from './controllers/chatController.js';
import { createAdminController } from './controllers/adminController.js';
import { createRealMatchController } from './controllers/realMatchController.js';
import { moderateChatMessage } from './ai/moderationService.js';
import { chatUserLimiter } from './middleware/rateLimit.js';
import { cricketApiService } from './services/cricketApiService.js';
import { createChatService } from './services/chatService.js';
import { createAiRouter } from './routes/aiRoutes.js';

export function createApp({
  getSimulator = () => null,
  getAllSimulators = () => [],
  getWsHub = () => null,
  realMatchSyncService = null,
  realMatchApiService = cricketApiService,
  moderator = moderateChatMessage,
  chatRateLimiter = chatUserLimiter,
  chatService = null,
} = {}) {
  const app = express();

  app.set('trust proxy', 1);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // CORS
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '64kb' }));
  app.use(apiRateLimiter);

  // Required health check endpoint
  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  const matchController = createMatchController({ getSimulator, getWsHub });
  const sharedChatService =
    chatService ||
    createChatService({
      moderator,
      rateLimiter: chatRateLimiter,
    });
  const chatController = createChatController({
    getWsHub,
    chatService: sharedChatService,
  });
  const adminController = createAdminController({ getAllSimulators, getWsHub });
  const realMatchController = createRealMatchController({
    apiService: realMatchApiService,
    syncService: realMatchSyncService,
  });

  app.use('/api/auth', createAuthRouter());
  app.use('/api/real-matches', createRealMatchRouter({ realMatchController }));
  app.use('/api/ai', createAiRouter());
  app.use('/api/matches', createMatchRouter({ matchController, chatController }));
  app.use('/api/admin', createAdminRouter({ adminController }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
