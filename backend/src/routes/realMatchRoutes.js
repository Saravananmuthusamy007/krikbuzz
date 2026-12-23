import { Router } from 'express';
import { authenticate, optionalAuthenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

export function createRealMatchRouter({ realMatchController }) {
  const router = Router();

  router.get('/status', asyncHandler(realMatchController.getStatus));
  router.get('/', optionalAuthenticate, asyncHandler(realMatchController.listCurrentMatches));
  router.get('/:externalId/info', asyncHandler(realMatchController.getMatchInfo));
  router.get('/:externalId/scorecard', asyncHandler(realMatchController.getMatchScorecard));
  router.get('/:externalId/bbb', asyncHandler(realMatchController.getMatchBallByBall));

  // Manual sync respects TTL cache for fans; admins can optionally pass force: true
  router.post('/:externalId/sync', optionalAuthenticate, asyncHandler(realMatchController.syncMatchNow));

  // Admin-only background polling control (prevents uncontrolled API quota drain)
  router.post(
    '/:externalId/track',
    authenticate,
    requireRole('admin'),
    asyncHandler(realMatchController.controlTracking)
  );

  return router;
}
