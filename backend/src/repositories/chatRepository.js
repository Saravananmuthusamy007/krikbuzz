import { query } from '../database/pool.js';

export const chatRepository = {
  async createMessage({
    userId,
    matchId,
    clientMessageId,
    message,
    moderationStatus = 'approved',
  }) {
    const res = await query(
      `WITH inserted AS (
         INSERT INTO chat_messages (
           user_id, match_id, client_message_id, message, moderation_status
         )
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, match_id, client_message_id) DO NOTHING
         RETURNING id, user_id, match_id, client_message_id,
                   message, moderation_status, created_at
       )
       SELECT id, user_id, match_id, client_message_id,
              message, moderation_status, created_at, true AS is_inserted
       FROM inserted
       UNION ALL
       SELECT id, user_id, match_id, client_message_id,
              message, moderation_status, created_at, false AS is_inserted
       FROM chat_messages
       WHERE user_id = $1
         AND match_id = $2
         AND client_message_id = $3
       LIMIT 1`,
      [userId, matchId, clientMessageId, message, moderationStatus]
    );
    return res.rows[0];
  },

  async getRecentMessages(matchId, limit = 50, before = null, beforeId = null) {
    const res = await query(
      `WITH page AS (
         SELECT
           c.id,
           c.user_id,
           u.name AS user_name,
           u.role AS user_role,
           c.match_id,
           c.client_message_id,
           c.message,
           c.moderation_status,
           c.created_at
         FROM chat_messages c
         INNER JOIN users u ON u.id = c.user_id
         WHERE c.match_id = $1
           AND c.moderation_status = 'approved'
           AND (
             $2::timestamptz IS NULL
             OR c.created_at < $2::timestamptz
             OR (
               c.created_at = $2::timestamptz
               AND $3::uuid IS NOT NULL
               AND c.id < $3::uuid
             )
           )
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT $4
       )
       SELECT *
       FROM page
       ORDER BY created_at ASC, id ASC`,
      [matchId, before, beforeId, limit]
    );

    return res.rows.map((row) => ({
      id: row.id,
      clientMessageId: row.client_message_id,
      userId: row.user_id,
      userName: row.user_name,
      senderName: row.user_name,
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
