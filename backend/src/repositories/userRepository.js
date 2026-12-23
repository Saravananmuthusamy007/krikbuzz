import { query } from '../database/pool.js';

export const userRepository = {
  async findByEmail(email) {
    const res = await query(
      `SELECT id, name, email, password_hash, role, created_at, updated_at
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [email]
    );
    return res.rows[0] || null;
  },

  async findById(id) {
    const res = await query(
      `SELECT id, name, email, role, created_at, updated_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [id]
    );
    return res.rows[0] || null;
  },

  async create({ name, email, passwordHash, role = 'fan' }) {
    const res = await query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, LOWER($2), $3, $4)
       RETURNING id, name, email, role, created_at, updated_at`,
      [name, email, passwordHash, role]
    );
    return res.rows[0];
  },

  async listAll(limit = 100) {
    const res = await query(
      `SELECT id, name, email, role, created_at, updated_at
       FROM users
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );
    return res.rows;
  },

  async countAll() {
    const res = await query('SELECT COUNT(*)::int AS count FROM users');
    return res.rows[0].count;
  },
};
