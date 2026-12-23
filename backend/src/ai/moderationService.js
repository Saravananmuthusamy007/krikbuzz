import { generateGeminiText, isGeminiConfigured } from './geminiClient.js';

const BLOCKED_PATTERNS = [
  { regex: /\b(kill\s+yourself|kys|i\s+will\s+kill\s+you|murder\s+you|bomb\s+threat|shoot\s+you)\b/i, reason: 'Threat or self-harm language detected' },
  { regex: /\b(nigger|faggot|retard|chink|spic|kike|cunt)\b/i, reason: 'Hate speech or severe slur detected' },
  { regex: /\b(fuck\s+you|fucking\s+idiot|motherfucker|asshole|bitch|bastard|dickhead|piece\s+of\s+shit)\b/i, reason: 'Abusive or profane harassment detected' },
  { regex: /\b(idiot|stupid\s+loser|moron|trash\s+human|die\s+already)\b/i, reason: 'Harassment or abusive language detected' },
  { regex: /\b(buy\s+crypto|free\s+bitcoin|whatsapp\s+me\s+at|telegram\.me|bit\.ly\/|earn\s+\$?\d+\s+daily)\b/i, reason: 'Spam or promotional link detected' },
];

const SEVERE_FALLBACK_WORDS = /\b(abuse|hate|threat|fuck|shit|slut|whore|scam|spam)\b/i;

function isSpammyRepetition(text) {
  if (/(.)\1{9,}/i.test(text)) return true;
  if (text.length > 25) {
    const letters = text.replace(/[^a-zA-Z]/g, '');
    if (letters.length > 20) {
      const upper = letters.replace(/[^A-Z]/g, '').length;
      if (upper / letters.length > 0.88) return true;
    }
  }
  return false;
}

export async function moderateChatMessage(rawText, { aiGenerator = generateGeminiText, geminiAvailable = isGeminiConfigured() } = {}) {
  const text = String(rawText || '').trim();

  if (!text) {
    return {
      allowed: false,
      status: 'blocked',
      reason: 'Message cannot be empty',
      source: 'rule',
    };
  }

  // Layer 1: Fast deterministic rule-based prefilter
  for (const rule of BLOCKED_PATTERNS) {
    if (rule.regex.test(text)) {
      return {
        allowed: false,
        status: 'blocked',
        reason: rule.reason,
        source: 'rule',
      };
    }
  }

  if (isSpammyRepetition(text)) {
    return {
      allowed: false,
      status: 'blocked',
      reason: 'Spammy formatting or excessive character repetition detected',
      source: 'rule',
    };
  }

  // Layer 2: Contextual AI moderation via Gemini (if available)
  if (geminiAvailable || aiGenerator !== generateGeminiText) {
    const prompt = [
      'You are a strict sports fan-chat moderator.',
      'Classify the user message for abuse, harassment, hate speech, threats, sexually explicit content, offensive slurs, or spam.',
      'Friendly cricket banter (e.g. "What a six!", "Come on Mavericks!", "Unlucky wicket") MUST be allowed.',
      'Respond ONLY with compact JSON: {"allowed": true|false, "reason": "short reason"}.',
      `Message: ${JSON.stringify(text)}`,
    ].join('\n');

    const response = await aiGenerator(prompt, {
      maxOutputTokens: 80,
      temperature: 0.0,
      timeoutMs: 5000,
    });

    if (response) {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          if (typeof parsed.allowed === 'boolean') {
            return {
              allowed: parsed.allowed,
              status: parsed.allowed ? 'approved' : 'blocked',
              reason: parsed.allowed
                ? 'Approved'
                : String(parsed.reason || 'Flagged by AI moderation').slice(0, 180),
              source: 'gemini',
            };
          }
        } catch {
          // Fall through to safe fallback policy below
        }
      }
    }
  }

  // Layer 3: Safe fallback when Gemini is unavailable
  if (SEVERE_FALLBACK_WORDS.test(text)) {
    return {
      allowed: false,
      status: 'blocked',
      reason: 'Blocked by safe fallback moderation policy',
      source: 'fallback',
    };
  }

  return {
    allowed: true,
    status: 'approved',
    reason: 'Approved by prefilter and safe fallback policy',
    source: 'fallback',
  };
}
