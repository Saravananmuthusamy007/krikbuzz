import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let aiClient = null;
let initialized = false;

export function isGeminiConfigured() {
  return Boolean(env.geminiApiKey && env.geminiApiKey.trim().length > 10 && !env.isTest);
}

export function getGeminiClient() {
  if (!isGeminiConfigured()) return null;
  if (!initialized) {
    try {
      aiClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
      initialized = true;
    } catch (err) {
      logger.warn('Failed to initialize Google GenAI client:', err.message);
      aiClient = null;
      initialized = true;
    }
  }
  return aiClient;
}

export async function generateGeminiText(prompt, { maxOutputTokens = 160, temperature = 0.4, timeoutMs = 8000 } = {}) {
  const client = getGeminiClient();
  if (!client) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const requestPromise = client.models.generateContent({
      model: env.geminiModel,
      contents: prompt,
      config: {
        temperature,
        maxOutputTokens,
      },
    });

    const timeoutPromise = new Promise((_, reject) => {
      controller.signal.addEventListener('abort', () => {
        reject(new Error('Gemini request timed out'));
      });
    });

    const response = await Promise.race([requestPromise, timeoutPromise]);
    const text = response?.text?.trim?.();
    return text || null;
  } catch (err) {
    logger.warn('Gemini generation failed; using fallback:', err.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
