import { createClient } from 'redis';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const CHANNEL_PREFIX = 'krikbuzz:match:';

/**
 * Optional Redis Pub/Sub adapter for multi-instance horizontal scaling.
 * PostgreSQL remains the persistent source of truth; Redis ONLY propagates
 * real-time fan-out events across backend instances.
 */
export class RedisPubSubAdapter {
  constructor(redisUrl = env.redisUrl) {
    this.redisUrl = redisUrl;
    this.publisher = null;
    this.subscriber = null;
    this.enabled = false;
    this.instanceId = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async connect(onMessage) {
    if (!this.redisUrl) {
      logger.info('REDIS_URL not set — running in single-instance WebSocket mode.');
      return false;
    }

    try {
      this.publisher = createClient({ url: this.redisUrl });
      this.subscriber = this.publisher.duplicate();

      this.publisher.on('error', (err) => logger.warn('Redis publisher error:', err.message));
      this.subscriber.on('error', (err) => logger.warn('Redis subscriber error:', err.message));

      await Promise.all([this.publisher.connect(), this.subscriber.connect()]);

      await this.subscriber.pSubscribe(`${CHANNEL_PREFIX}*`, (rawMessage, channel) => {
        try {
          const parsed = JSON.parse(rawMessage);
          if (parsed?.origin === this.instanceId) {
            return; // Already broadcast locally
          }
          const matchId = channel.slice(CHANNEL_PREFIX.length);
          if (onMessage) {
            onMessage(matchId, parsed.payload);
          }
        } catch (err) {
          logger.warn('Failed to parse Redis pub/sub message:', err.message);
        }
      });

      this.enabled = true;
      logger.info('Redis Pub/Sub connected for multi-instance WebSocket scaling.');
      return true;
    } catch (err) {
      logger.warn('Redis unavailable — continuing in single-instance mode:', err.message);
      await this.disconnect();
      return false;
    }
  }

  async publish(matchId, payload) {
    if (!this.enabled || !this.publisher) return false;
    try {
      await this.publisher.publish(
        `${CHANNEL_PREFIX}${matchId}`,
        JSON.stringify({ origin: this.instanceId, payload })
      );
      return true;
    } catch (err) {
      logger.warn('Redis publish failed:', err.message);
      return false;
    }
  }

  async disconnect() {
    this.enabled = false;
    const tasks = [];
    if (this.subscriber) {
      tasks.push(this.subscriber.quit().catch(() => {}));
      this.subscriber = null;
    }
    if (this.publisher) {
      tasks.push(this.publisher.quit().catch(() => {}));
      this.publisher = null;
    }
    await Promise.all(tasks);
  }
}
