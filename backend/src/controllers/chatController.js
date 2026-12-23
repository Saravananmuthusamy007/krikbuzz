import { chatRepository } from '../repositories/chatRepository.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { moderateChatMessage } from '../ai/moderationService.js';
import { chatUserLimiter } from '../middleware/rateLimit.js';
import { AppError } from '../utils/errors.js';

export function createChatController({ getWsHub, moderator = moderateChatMessage, rateLimiter = chatUserLimiter } = {}) {
  return {
    async getMessages(req, res) {
      const { id } = req.params;
      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      const limit = Math.min(Math.max(1, Number(req.query.limit || 60)), 200);
      const messages = await chatRepository.getRecentMessages(id, limit);
      return res.status(200).json({ messages });
    },

    async postMessage(req, res) {
      const { id } = req.params;
      const { text } = req.body;

      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      // Server-side per-user sliding window rate limit: max 5 messages per 10 seconds
      const limitResult = rateLimiter.check(`${req.user.id}`);
      if (!limitResult.allowed) {
        const retrySec = Math.ceil(limitResult.retryAfterMs / 1000);
        res.setHeader('Retry-After', String(retrySec));
        throw new AppError(
          `Rate limit exceeded. Maximum ${limitResult.limit} messages per 10 seconds. Try again in ${retrySec}s.`,
          429,
          'CHAT_RATE_LIMITED'
        );
      }

      // Rule prefilter + Gemini contextual moderation + safe fallback
      const mod = await moderator(text);
      if (!mod.allowed) {
        // Log audit event separately — NEVER persist as approved & NEVER broadcast!
        await chatRepository.logModerationEvent({
          userId: req.user.id,
          matchId: id,
          reason: mod.reason,
          source: mod.source,
          snippet: text,
        });

        return res.status(422).json({
          error: 'Message blocked by moderation policy.',
          code: 'MODERATION_BLOCKED',
          reason: mod.reason,
          moderationStatus: 'blocked',
          source: mod.source,
        });
      }

      const saved = await chatRepository.createMessage({
        userId: req.user.id,
        matchId: id,
        message: text,
        moderationStatus: 'approved',
      });

      const chatPayload = {
        id: saved.id,
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        matchId: id,
        text: saved.message,
        moderationStatus: saved.moderation_status,
        createdAt: saved.created_at instanceof Date ? saved.created_at.toISOString() : saved.created_at,
      };

      const wsHub = getWsHub?.();
      if (wsHub) {
        wsHub.broadcastEvent(id, {
          type: 'chat',
          matchId: id,
          message: chatPayload,
        });
      }

      return res.status(201).json({
        message: chatPayload,
      });
    },
  };
}
