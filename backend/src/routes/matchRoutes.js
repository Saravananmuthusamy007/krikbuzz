import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import {
  validate,
  predictionSchema,
  chatMessageSchema,
  askMatchSchema,
  simulateControlSchema,
} from '../validators/schemas.js';
import { asyncHandler } from '../utils/errors.js';

export function createMatchRouter({ matchController, chatController }) {
  const router = Router();

  router.get('/', asyncHandler(matchController.listMatches));
  router.get('/:id', asyncHandler(matchController.getMatchDetail));
  router.get('/:id/balls', asyncHandler(matchController.getMatchBalls));
  router.get('/:id/leaderboard', asyncHandler(matchController.getLeaderboard));
  router.get('/:id/summaries', asyncHandler(matchController.getSummaries));

  // Predictions (authenticated fans & admins)
  router.post(
    '/:id/predictions',
    authenticate,
    validate(predictionSchema),
    asyncHandler(matchController.submitPrediction)
  );
  router.get(
    '/:id/predictions/me',
    authenticate,
    asyncHandler(matchController.getMyPredictions)
  );

  // Fan chat
  router.get('/:id/chat', asyncHandler(chatController.getMessages));
  router.post(
    '/:id/chat',
    authenticate,
    validate(chatMessageSchema),
    asyncHandler(chatController.postMessage)
  );

  // Ask the Match grounded AI assistant
  router.post(
    '/:id/ask',
    validate(askMatchSchema),
    asyncHandler(matchController.askMatch)
  );

  // Admin-only simulation endpoint
  router.post(
    '/:id/simulate',
    authenticate,
    requireRole('admin'),
    validate(simulateControlSchema),
    asyncHandler(matchController.controlSimulator)
  );

  return router;
}
