import { jest } from '@jest/globals';
import { createChatService } from '../src/services/chatService.js';
import { SlidingWindowLimiter } from '../src/middleware/rateLimit.js';

describe('Chat service — persistence, idempotency, moderation & rate limiting', () => {
  const user = {
    id: 'user-1',
    name: 'Fan One',
    role: 'fan',
  };

  test('persists accepted messages with clientMessageId and returns an idempotent result', async () => {
    const saved = {
      id: 'message-1',
      client_message_id: 'client-1',
      message: 'What a shot!',
      moderation_status: 'approved',
      created_at: new Date('2026-12-24T06:00:00.000Z'),
    };
    const repository = {
      createMessage: jest
        .fn()
        .mockResolvedValueOnce({ ...saved, is_inserted: true })
        .mockResolvedValueOnce({ ...saved, is_inserted: false }),
      logModerationEvent: jest.fn(),
      getRecentMessages: jest.fn(),
    };
    const service = createChatService({
      repository,
      moderator: async () => ({ allowed: true, source: 'fallback' }),
      rateLimiter: new SlidingWindowLimiter(5, 10000),
    });

    const first = await service.processMessage({
      matchId: 'demo',
      user,
      clientMessageId: 'client-1',
      text: 'What a shot!',
    });
    const retry = await service.processMessage({
      matchId: 'demo',
      user,
      clientMessageId: 'client-1',
      text: 'What a shot!',
    });

    expect(first.id).toBe('message-1');
    expect(retry.id).toBe('message-1');
    expect(first.isDuplicate).toBe(false);
    expect(retry.isDuplicate).toBe(true);
    expect(repository.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        matchId: 'demo',
        clientMessageId: 'client-1',
        message: 'What a shot!',
      })
    );
  });

  test('rejects abusive messages, logs moderation audit, and does not persist', async () => {
    const repository = {
      createMessage: jest.fn(),
      logModerationEvent: jest.fn().mockResolvedValue(undefined),
      getRecentMessages: jest.fn(),
    };
    const service = createChatService({
      repository,
      moderator: async () => ({
        allowed: false,
        reason: 'Harassment',
        source: 'rule',
      }),
      rateLimiter: new SlidingWindowLimiter(5, 10000),
    });

    await expect(
      service.processMessage({
        matchId: 'demo',
        user,
        clientMessageId: 'client-2',
        text: 'abusive text',
      })
    ).rejects.toMatchObject({
      code: 'MODERATION_BLOCKED',
      statusCode: 422,
    });
    expect(repository.logModerationEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        matchId: 'demo',
        reason: 'Harassment',
      })
    );
    expect(repository.createMessage).not.toHaveBeenCalled();
  });

  test('enforces 5 messages per 10 seconds per user', async () => {
    const repository = {
      createMessage: jest.fn().mockImplementation(async ({ clientMessageId }) => ({
        id: `message-${clientMessageId}`,
        message: 'Great shot!',
        moderation_status: 'approved',
        created_at: new Date(),
      })),
      logModerationEvent: jest.fn(),
      getRecentMessages: jest.fn(),
    };
    const service = createChatService({
      repository,
      moderator: async () => ({ allowed: true, source: 'fallback' }),
      rateLimiter: new SlidingWindowLimiter(1, 10000),
    });

    await service.processMessage({
      matchId: 'demo',
      user,
      clientMessageId: 'client-3',
      text: 'Great shot!',
    });
    await expect(
      service.processMessage({
        matchId: 'demo',
        user,
        clientMessageId: 'client-4',
        text: 'Great shot!',
      })
    ).rejects.toMatchObject({
      code: 'CHAT_RATE_LIMITED',
      statusCode: 429,
    });
  });

  test('returns chronological history and forwards pagination cursor', async () => {
    const repository = {
      createMessage: jest.fn(),
      logModerationEvent: jest.fn(),
      getRecentMessages: jest.fn().mockResolvedValue([
        { id: 'message-2', createdAt: '2026-12-24T06:00:01.000Z' },
      ]),
    };
    const service = createChatService({ repository });

    const history = await service.getHistory(
      'cric_real',
      50,
      '2026-12-24T06:00:01.000Z',
      'message-2'
    );

    expect(history).toHaveLength(1);
    expect(repository.getRecentMessages).toHaveBeenCalledWith(
      'cric_real',
      50,
      '2026-12-24T06:00:01.000Z',
      'message-2'
    );
  });
});
