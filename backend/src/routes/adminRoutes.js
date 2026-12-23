import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

export function createAdminRouter({ adminController }) {
  const router = Router();

  router.use(authenticate, requireRole('admin'));
  router.get('/overview', asyncHandler(adminController.getOverview));
  router.delete('/chat/:messageId', asyncHandler(adminController.deleteChatMessage));

  return router;
}
