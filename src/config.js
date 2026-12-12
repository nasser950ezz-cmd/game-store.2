import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development','test','production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  APP_ORIGIN: z.string().url(),
  ADMIN_NAME: z.string().min(2).max(100),
  ADMIN_EMAIL: z.string().email(),
  ADMIN_PASSWORD: z.string().min(14),
  FAWRY_MODE: z.enum(['staging','production']).default('staging'),
  FAWRY_MERCHANT_CODE: z.string().optional().default(''),
  FAWRY_SECURE_KEY: z.string().optional().default(''),
  FAWRY_CHARGE_URL: z.string().url().default('https://atfawry.fawrystaging.com/ECommerceWeb/Fawry/payments/charge'),
  FAWRY_PAYMENT_METHOD: z.enum(['PAYATFAWRY','MYFAWRY']).default('PAYATFAWRY'),
  FAWRY_WEBHOOK_URL: z.string().url().optional().default('')
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}
export const config = parsed.data;
if (config.NODE_ENV === 'production' && !config.APP_ORIGIN.startsWith('https://')) {
  console.error('APP_ORIGIN must use HTTPS in production.');
  process.exit(1);
}
if (config.NODE_ENV === 'production' && config.FAWRY_MODE !== 'production') {
  console.warn('Production app is running with Fawry staging mode. Live payments are disabled.');
}
