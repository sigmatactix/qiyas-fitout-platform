import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load repo root .env when running inside apps/api
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const isProd = process.env['NODE_ENV'] === 'production';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  COOKIE_SECRET: z.string().min(16).optional(),
  STORAGE_SIGNING_SECRET: z.string().min(16).optional(),
  DATABASE_URL: z.string().optional().default(''),
  PGLITE_DIR: z.string().default('./data/pglite'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./data/uploads'),
  S3_BUCKET: z.string().optional().default(''),
  S3_REGION: z.string().default('me-central-1'),
  S3_ENDPOINT: z.string().optional().default(''),
  LAYA_BASE_URL: z.string().optional().default('http://127.0.0.1:8000'),
  LAYA_TIMEOUT_MS: z.coerce.number().int().min(250).max(30000).default(2500),
  LAYA_MIN_CONFIDENCE: z.coerce.number().min(0.1).max(0.99).default(0.62),
  CONCEPT_IMAGE_PROVIDER: z.enum(['disabled']).default('disabled'),
  PDF_BROWSER_PATH: z.string().optional().default(''),
  SEED_DEMO_DATA: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
});

const parsed = envSchema.parse(process.env);

const devEphemeralSecret = crypto.createHash('sha256').update('qiyas-local-dev-only-cookie-key').digest('hex');
const devEphemeralStorageSecret = crypto
  .createHash('sha256')
  .update('qiyas-local-dev-only-storage-key')
  .digest('hex');

if (isProd && (!parsed.COOKIE_SECRET || !parsed.STORAGE_SIGNING_SECRET)) {
  throw new Error('COOKIE_SECRET and STORAGE_SIGNING_SECRET are required in production.');
}

const repoRoot = path.resolve(__dirname, '../../..');

export const config = {
  ...parsed,
  isProd,
  repoRoot,
  pgliteDir: path.isAbsolute(parsed.PGLITE_DIR)
    ? parsed.PGLITE_DIR
    : path.resolve(repoRoot, parsed.PGLITE_DIR),
  storageLocalDir: path.isAbsolute(parsed.STORAGE_LOCAL_DIR)
    ? parsed.STORAGE_LOCAL_DIR
    : path.resolve(repoRoot, parsed.STORAGE_LOCAL_DIR),
  cookieSecret: parsed.COOKIE_SECRET ?? devEphemeralSecret,
  storageSigningSecret: parsed.STORAGE_SIGNING_SECRET ?? devEphemeralStorageSecret,
};
