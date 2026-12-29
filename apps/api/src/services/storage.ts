import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

export interface StoredFileMeta {
  storageKey: string;
  sha256: string;
  sizeBytes: number;
}

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

export function isAllowedMimeType(mimeType: string): boolean {
  return mimeType in ALLOWED_MIME_EXTENSIONS;
}

export function extForMime(mimeType: string): string {
  return ALLOWED_MIME_EXTENSIONS[mimeType] ?? 'bin';
}

export async function saveLocalFile(
  tenantId: string,
  mimeType: string,
  buffer: Buffer,
  overrideDir?: string,
): Promise<StoredFileMeta> {
  const baseDir = overrideDir ?? config.storageLocalDir;
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9-]/g, '');
  const fileName = `${crypto.randomUUID()}.${extForMime(mimeType)}`;
  const storageKey = `${safeTenant}/${fileName}`;
  const fullPath = path.resolve(baseDir, storageKey);
  if (!fullPath.startsWith(path.resolve(baseDir))) {
    throw new Error('Invalid storage path');
  }

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return {
    storageKey,
    sha256,
    sizeBytes: buffer.byteLength,
  };
}

export async function readLocalFile(storageKey: string, overrideDir?: string): Promise<Buffer> {
  const baseDir = path.resolve(overrideDir ?? config.storageLocalDir);
  const fullPath = path.resolve(baseDir, storageKey);
  if (!fullPath.startsWith(baseDir)) {
    throw new Error('Invalid storage key');
  }
  return fs.readFile(fullPath);
}

export function createSignedFileUrl(assetId: string, ttlSeconds: number = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto
    .createHmac('sha256', config.storageSigningSecret)
    .update(`${assetId}:${exp}`)
    .digest('base64url');
  return `/api/v1/files/${assetId}?exp=${exp}&sig=${sig}`;
}

export function verifySignedFileParams(assetId: string, expRaw: string, sig: string): boolean {
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = crypto
    .createHmac('sha256', config.storageSigningSecret)
    .update(`${assetId}:${exp}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
