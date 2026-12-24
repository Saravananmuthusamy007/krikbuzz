DROP INDEX IF EXISTS uq_chat_messages_user_match_client_message;

ALTER TABLE chat_messages
  DROP CONSTRAINT IF EXISTS uq_chat_messages_user_match_client_message;

ALTER TABLE chat_messages
  ADD CONSTRAINT uq_chat_messages_user_match_client_message
  UNIQUE (user_id, match_id, client_message_id);
