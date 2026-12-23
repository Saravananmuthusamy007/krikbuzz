import { query } from '../database/pool.js';

export const chatRepository = {
  async createMessage({ userId, matchId, message, moderationStatus = 'approved' }) {
    const res = await query(
      `INSERT INTO chat_messages (user_id, match_id, message, moderation_status)
       VALUES ($1, $2, $3, $4)
       RETURNING id, user_id, match_id, message, moderation_status, created_at`,
      [userId, matchId, message, moderationStatus]
    );
    return res.rows[0];
  },

  async getRecentMessages(matchId, limit = 60) {
    const res = await query(
      `SELECT
         c.id,
         c.user_id,
         u.name AS user_name,
         u.role AS user_role,
         c.match_id,
         c.message,
         c.moderation_status,
         c.created_at
       FROM chat_messages c
       INNER JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1 AND c.moderation_status = 'approved'
       ORDER BY c.created_at DESC
       LIMIT $2`,
      [matchId, limit]
    );

    return res.rows.reverse().map((row) => ({
      id: row.id,
      userId: row.user_id,
      userName: row.user_name,
      userRole: row.user_role,
      matchId: row.match_id,
      text: row.message,
      moderationStatus: row.moderation_status,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    }));
  },

  async logModerationEvent({ userId, matchId, reason, source, snippet }) {
    const safeSnippet = snippet ? String(snippet).slice(0, 120) : null;
    await query(
      `INSERT INTO moderation_events (user_id, match_id, reason, source, snippet)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, matchId, reason.slice(0, 200), source, safeSnippet]
    );
  },

  async getModerationEvents(matchId = null, limit = 50) {
    const params = matchId ? [matchId, limit] : [limit];
    const whereClause = matchId ? 'WHERE m.match_id = $1' : '';
    const limitParam = matchId ? '$2' : '$1';

    const res = await query(
      `SELECT m.id, m.match_id, m.user_id, u.name AS user_name, u.email AS user_email,
              m.reason, m.source, m.snippet, m.created_at
       FROM moderation_events m
       LEFT JOIN users u ON u.id = m.user_id
       ${whereClause}
       ORDER BY m.created_at DESC
       LIMIT ${limitParam}`,
      params
    );
    return res.rows;
  },

  async deleteMessage(messageId) {
    const res = await query('DELETE FROM chat_messages WHERE id = $1 RETURNING id', [messageId]);
    return res.rows[0] || null;
  },
};
