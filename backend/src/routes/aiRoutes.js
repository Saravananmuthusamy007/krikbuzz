import { Router } from 'express';
import { aiController } from '../controllers/aiController.js';
import { aiChatSchema, validate } from '../validators/schemas.js';
import { asyncHandler } from '../utils/errors.js';

export function createAiRouter() {
  const router = Router();
  router.post('/chat', validate(aiChatSchema), asyncHandler(aiController.chat));
  return router;
}
