import { randomUUID } from 'crypto';
import { matchRepository } from '../repositories/matchRepository.js';
import { createChatService } from '../services/chatService.js';
import { AppError } from '../utils/errors.js';

export function createChatController({ getWsHub, chatService = null } = {}) {
  const service = chatService || createChatService();

  return {
    async getMessages(req, res) {
      const { id } = req.params;
      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      const limit = Math.min(Math.max(1, Number(req.query.limit || 50)), 200);
      const before = req.query.before ? String(req.query.before) : null;
      const beforeId = req.query.beforeId ? String(req.query.beforeId) : null;

      if (before && Number.isNaN(Date.parse(before))) {
        throw new AppError('Invalid chat history cursor.', 400, 'INVALID_CHAT_CURSOR');
      }
      if (beforeId && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(beforeId)) {
        throw new AppError('Invalid chat history cursor.', 400, 'INVALID_CHAT_CURSOR');
      }

      const messages = await service.getHistory(id, limit, before, beforeId);
      const oldest = messages[0];
      return res.status(200).json({
        messages,
        nextCursor:
          messages.length === limit && oldest
            ? { before: oldest.createdAt, beforeId: oldest.id }
            : null,
      });
    },

    async postMessage(req, res) {
      const { id } = req.params;
      const { text } = req.body;

      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      const chatPayload = await service.processMessage({
        matchId: id,
        user: req.user,
        clientMessageId: req.body.clientMessageId || randomUUID(),
        text,
      });

      const wsHub = getWsHub?.();
      if (wsHub && !chatPayload.isDuplicate) {
        wsHub.broadcastEvent(id, {
          type: 'chat:new_message',
          payload: chatPayload,
        });
      }

      return res.status(201).json({
        message: chatPayload,
      });
    },
  };
}
