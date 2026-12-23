import bcrypt from 'bcryptjs';
import { userRepository } from '../repositories/userRepository.js';
import { signAuthToken, signWsTicket } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.created_at,
  };
}

export const authController = {
  async signup(req, res) {
    const { name, email, password } = req.body;

    const existing = await userRepository.findByEmail(email);
    if (existing) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // SECURITY: Public signup ALWAYS assigns 'fan' role regardless of request payload
    const user = await userRepository.create({
      name,
      email,
      passwordHash,
      role: 'fan',
    });

    const token = signAuthToken(user);
    return res.status(201).json({
      token,
      user: sanitizeUser(user),
    });
  },

  async login(req, res) {
    const { email, password } = req.body;

    const user = await userRepository.findByEmail(email);
    if (!user) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const token = signAuthToken(user);
    return res.status(200).json({
      token,
      user: sanitizeUser(user),
    });
  },

  async me(req, res) {
    const user = await userRepository.findById(req.user.id);
    if (!user) {
      throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
    }
    return res.status(200).json({ user: sanitizeUser(user) });
  },

  async createWsTicket(req, res) {
    const ticket = signWsTicket(req.user);
    return res.status(200).json({ ticket, expiresIn: 60 });
  },
};
