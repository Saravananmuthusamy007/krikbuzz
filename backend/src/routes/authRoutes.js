import { Router } from 'express';
import { authController } from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validate, signupSchema, loginSchema } from '../validators/schemas.js';
import { asyncHandler } from '../utils/errors.js';

export function createAuthRouter() {
  const router = Router();

  router.post('/signup', authRateLimiter, validate(signupSchema), asyncHandler(authController.signup));
  router.post('/login', authRateLimiter, validate(loginSchema), asyncHandler(authController.login));
  router.get('/me', authenticate, asyncHandler(authController.me));
  router.post('/ws-ticket', authenticate, asyncHandler(authController.createWsTicket));

  return router;
}
