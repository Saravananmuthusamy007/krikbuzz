import dotenv from 'dotenv';

dotenv.config();

const parseOrigins = (value) => {
  if (!value) return ['http://localhost:5173', 'http://127.0.0.1:5173'];
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT || 5000),

  databaseUrl: process.env.DATABASE_URL || '',
  dbSsl: process.env.DB_SSL === 'true',
  dbPoolMax: Number(process.env.DB_POOL_MAX || 20),

  jwtSecret:
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'dev-only-jwt-secret-change-before-production-32chars'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
  wsTicketSecret:
    process.env.WS_TICKET_SECRET ||
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'dev-only-ws-ticket-secret-change-before-production'),

  corsOrigins: parseOrigins(process.env.CORS_ORIGIN),

  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',

  redisUrl: process.env.REDIS_URL || '',

  // CricketData.org (CricAPI) real-world match integration (backend-only!)
  cricketApiKey: process.env.CRICKET_API_KEY || '',
  cricketApiBaseUrl: (process.env.CRICKET_API_BASE_URL || 'https://api.cricapi.com/v1').replace(/\/$/, ''),
  cricketApiListCacheMs: Math.max(60000, Number(process.env.CRICKET_API_LIST_CACHE_MS || 300000)),
  cricketApiDetailCacheMs: Math.max(30000, Number(process.env.CRICKET_API_DETAIL_CACHE_MS || 60000)),
  cricketApiPollIntervalMs: Math.max(30000, Number(process.env.CRICKET_API_POLL_INTERVAL_MS || 120000)),
  cricketApiQuotaReserve: Math.max(0, Number(process.env.CRICKET_API_QUOTA_RESERVE || 5)),
  cricketApiTimeoutMs: Math.max(3000, Number(process.env.CRICKET_API_TIMEOUT_MS || 10000)),

  simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
  simulatorIntervalMs: Math.max(1000, Number(process.env.SIMULATOR_INTERVAL_MS || 3000)),
  demoMatchId: process.env.DEMO_MATCH_ID || 'demo',
  demoOversPerInnings: Math.max(2, Math.min(50, Number(process.env.DEMO_OVERS_PER_INNINGS || 20))),

  adminName: process.env.ADMIN_NAME || 'Match Admin',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || 'ChangeMeAdmin123!',

  seedDemoFan: process.env.SEED_DEMO_FAN !== 'false',
  demoFanName: process.env.DEMO_FAN_NAME || 'Demo Fan',
  demoFanEmail: process.env.DEMO_FAN_EMAIL || 'fan@example.com',
  demoFanPassword: process.env.DEMO_FAN_PASSWORD || 'password123',

  chatRateLimitMax: Number(process.env.CHAT_RATE_LIMIT_MAX || 5),
  chatRateLimitWindowMs: Number(process.env.CHAT_RATE_LIMIT_WINDOW_MS || 10000),
  apiRateLimitMax: Number(process.env.API_RATE_LIMIT_MAX || 300),
  apiRateLimitWindowMs: Number(process.env.API_RATE_LIMIT_WINDOW_MS || 60000),
};

export function validateEnv() {
  if (env.isProduction) {
    const missing = [];
    if (!env.databaseUrl) missing.push('DATABASE_URL');
    if (!env.jwtSecret || env.jwtSecret.length < 32) missing.push('JWT_SECRET (min 32 chars)');
    if (missing.length > 0) {
      throw new Error(`Missing required production env variables: ${missing.join(', ')}`);
    }
  }
}
