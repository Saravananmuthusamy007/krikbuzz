const formatTimestamp = () => new Date().toISOString();

const shouldLogDebug = process.env.LOG_LEVEL === 'debug';

export const logger = {
  info(message, meta) {
    if (process.env.NODE_ENV === 'test' && process.env.TEST_VERBOSE !== 'true') return;
    if (meta !== undefined) {
      console.log(`[${formatTimestamp()}] INFO  ${message}`, meta);
    } else {
      console.log(`[${formatTimestamp()}] INFO  ${message}`);
    }
  },
  warn(message, meta) {
    if (process.env.NODE_ENV === 'test' && process.env.TEST_VERBOSE !== 'true') return;
    if (meta !== undefined) {
      console.warn(`[${formatTimestamp()}] WARN  ${message}`, meta);
    } else {
      console.warn(`[${formatTimestamp()}] WARN  ${message}`);
    }
  },
  error(message, meta) {
    if (meta !== undefined) {
      console.error(`[${formatTimestamp()}] ERROR ${message}`, meta);
    } else {
      console.error(`[${formatTimestamp()}] ERROR ${message}`);
    }
  },
  debug(message, meta) {
    if (!shouldLogDebug) return;
    if (meta !== undefined) {
      console.debug(`[${formatTimestamp()}] DEBUG ${message}`, meta);
    } else {
      console.debug(`[${formatTimestamp()}] DEBUG ${message}`);
    }
  },
};
