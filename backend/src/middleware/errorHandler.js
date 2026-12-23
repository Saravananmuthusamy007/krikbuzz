import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
    code: 'NOT_FOUND',
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err.isOperational) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  // PostgreSQL common constraint codes
  if (err.code === '23505') {
    return res.status(409).json({
      error: 'A record with these unique values already exists.',
      code: 'CONFLICT',
    });
  }

  if (err.code === '22P02') {
    return res.status(400).json({
      error: 'Invalid identifier or input format.',
      code: 'INVALID_INPUT',
    });
  }

  logger.error('Unhandled server error:', err);

  return res.status(500).json({
    error: env.isProduction ? 'Internal server error' : err.message || 'Internal server error',
    code: 'INTERNAL_ERROR',
  });
}
