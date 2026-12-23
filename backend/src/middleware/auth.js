import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    env.jwtSecret,
    {
      expiresIn: env.jwtExpiresIn,
      issuer: 'krikbuzz-live',
    }
  );
}

export function signWsTicket(user) {
  return jwt.sign(
    {
      sub: user.id,
      name: user.name,
      role: user.role,
      purpose: 'ws-ticket',
    },
    env.wsTicketSecret,
    {
      expiresIn: '60s',
      issuer: 'krikbuzz-live',
    }
  );
}

export function verifyWsTicket(ticket) {
  try {
    const payload = jwt.verify(ticket, env.wsTicketSecret, { issuer: 'krikbuzz-live' });
    if (payload.purpose !== 'ws-ticket') {
      return null;
    }
    return {
      id: payload.sub,
      name: payload.name,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice(7).trim();
  return token || null;
}

export function authenticate(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(new AppError('Authentication required. Please log in.', 401, 'UNAUTHORIZED'));
  }

  try {
    const payload = jwt.verify(token, env.jwtSecret, { issuer: 'krikbuzz-live' });
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
    };
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(new AppError('Session expired. Please log in again.', 401, 'TOKEN_EXPIRED'));
    }
    return next(new AppError('Invalid authentication token.', 401, 'INVALID_TOKEN'));
  }
}

export function optionalAuthenticate(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const payload = jwt.verify(token, env.jwtSecret, { issuer: 'krikbuzz-live' });
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
    };
  } catch {
    req.user = null;
  }
  return next();
}

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Forbidden. Insufficient permissions.', 403, 'FORBIDDEN'));
    }
    return next();
  };
}
