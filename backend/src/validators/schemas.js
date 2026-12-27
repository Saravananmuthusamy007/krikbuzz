import { z } from 'zod';

export const signupSchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(100, 'Name must be at most 100 characters'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address')
    .max(255),
  password: z
    .string({ required_error: 'Password is required' })
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password is too long'),
});

export const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required'),
});

export const ALLOWED_BUCKETS = ['0-5', '6-10', '11+'];

export const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+'], {
    errorMap: () => ({ message: 'Bucket must be one of: 0-5, 6-10, 11+' }),
  }),
});

export const chatMessageSchema = z.object({
  text: z
    .string({ required_error: 'Message text is required' })
    .trim()
    .min(1, 'Message cannot be empty')
    .max(500, 'Message must be 500 characters or fewer'),
  clientMessageId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.:-]+$/, 'Client message ID contains invalid characters')
    .max(128, 'Client message ID is too long')
    .optional(),
});

export const askMatchSchema = z.object({
  question: z
    .string({ required_error: 'Question is required' })
    .trim()
    .min(1, 'Question cannot be empty')
    .max(300, 'Question must be 300 characters or fewer'),
  conversationId: z.string().trim().regex(/^[A-Za-z0-9_.:-]+$/).max(128).nullable().optional(),
});

export const aiChatSchema = z.object({
  message: z
    .string({ required_error: 'Message is required' })
    .trim()
    .min(1, 'Message cannot be empty')
    .max(300, 'Message must be 300 characters or fewer'),
  matchId: z.string().trim().min(1).max(64).optional(),
  conversationId: z.string().trim().regex(/^[A-Za-z0-9_.:-]+$/).max(128).nullable().optional(),
});

export const simulateControlSchema = z
  .object({
    action: z.enum(['start', 'stop', 'restart', 'tick', 'status']).optional().default('tick'),
    intervalMs: z.coerce.number().int().min(1000).max(30000).optional(),
  })
  .optional()
  .default({ action: 'tick' });

export function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const issues = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }));
      return res.status(400).json({
        error: issues[0]?.message || 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: issues,
      });
    }
    req[source] = result.data;
    return next();
  };
}
