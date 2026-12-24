ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS client_message_id VARCHAR(128);

UPDATE chat_messages
SET client_message_id = 'legacy-' || id::text
WHERE client_message_id IS NULL;

ALTER TABLE chat_messages
  ALTER COLUMN client_message_id SET NOT NULL;

ALTER TABLE chat_messages
  ADD CONSTRAINT uq_chat_messages_user_match_client_message
  UNIQUE (user_id, match_id, client_message_id);

CREATE INDEX IF NOT EXISTS idx_chat_messages_match_created_id
  ON chat_messages (match_id, created_at DESC, id DESC);
