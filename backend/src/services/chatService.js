import { randomUUID } from 'crypto';
import { chatRepository } from '../repositories/chatRepository.js';
import { moderateChatMessage } from '../ai/moderationService.js';
import { chatUserLimiter } from '../middleware/rateLimit.js';
import { AppError } from '../utils/errors.js';

function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : value;
}

export function createChatService({
  repository = chatRepository,
  moderator = moderateChatMessage,
  rateLimiter = chatUserLimiter,
} = {}) {
  return {
    async processMessage({ matchId, user, clientMessageId, text }) {
      const idempotencyKey = clientMessageId || randomUUID();
      const limitResult = rateLimiter.check(`${user.id}`);
      if (!limitResult.allowed) {
        const retrySec = Math.ceil(limitResult.retryAfterMs / 1000);
        const err = new AppError(
          `Rate limit exceeded. Maximum ${limitResult.limit} messages per 10 seconds. Try again in ${retrySec}s.`,
          429,
          'CHAT_RATE_LIMITED'
        );
        err.retryAfterMs = limitResult.retryAfterMs;
        throw err;
      }

      const moderation = await moderator(text);
      if (!moderation.allowed) {
        await repository.logModerationEvent({
          userId: user.id,
          matchId,
          reason: moderation.reason,
          source: moderation.source,
          snippet: text,
        });

        const err = new AppError(
          'Message blocked by moderation policy.',
          422,
          'MODERATION_BLOCKED',
          {
            reason: moderation.reason,
            moderationStatus: 'blocked',
            source: moderation.source,
          }
        );
        err.reason = moderation.reason;
        err.source = moderation.source;
        throw err;
      }

      const saved = await repository.createMessage({
        userId: user.id,
        matchId,
        clientMessageId: idempotencyKey,
        message: text,
        moderationStatus: 'approved',
      });

      return {
        id: saved.id,
        clientMessageId: saved.client_message_id || idempotencyKey,
        matchId,
        userId: user.id,
        senderName: user.name,
        userName: user.name,
        userRole: user.role,
        text: saved.message,
        moderationStatus: saved.moderation_status,
        createdAt: toIsoString(saved.created_at),
        isDuplicate: saved.is_inserted === false,
      };
    },

    async getHistory(matchId, limit = 50, before = null, beforeId = null) {
      return repository.getRecentMessages(matchId, limit, before, beforeId);
    },
  };
}

export const chatService = createChatService();
