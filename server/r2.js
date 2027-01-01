import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';

export function getR2Config() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (process.env.R2_BUCKET || '').trim();
  const prefix = (process.env.R2_PREFIX || 'bn-palace').trim().replace(/^\/+|\/+$/g, '');
  // Strip accidental whitespace inside public URL (e.g. ". r2.dev")
  const publicUrl = (process.env.R2_PUBLIC_URL || '').replace(/\s+/g, '').replace(/\/+$/, '');

  const enabled = Boolean(accountId && accessKeyId && secretAccessKey && bucket && publicUrl);
  return { enabled, accountId, accessKeyId, secretAccessKey, bucket, prefix, publicUrl };
}

let cachedClient = null;
let cachedSignature = '';

function getClient(cfg) {
  const sig = `${cfg.accountId}:${cfg.accessKeyId}:${cfg.bucket}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
    cachedSignature = sig;
  }
  return cachedClient;
}

const MIME_BY_EXT = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.avif': 'image/avif',
};

function sanitizeBaseName(name) {
  return path
    .basename(name, path.extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'photo';
}

export async function uploadBufferToR2({ buffer, originalName, contentType, keyOverride }) {
  const cfg = getR2Config();
  if (!cfg.enabled) {
    throw new Error('Cloudflare R2 is not configured');
  }
  const ext = (path.extname(originalName || '').toLowerCase() || '.webp');
  const resolvedMime = contentType || MIME_BY_EXT[ext] || 'application/octet-stream';
  const key = keyOverride
    ? `${cfg.prefix}/${keyOverride.replace(/^\/+/, '')}`
    : `${cfg.prefix}/uploads/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${sanitizeBaseName(originalName)}${ext}`;

  const client = getClient(cfg);
  await client.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: buffer,
      ContentType: resolvedMime,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );

  return {
    key,
    url: `${cfg.publicUrl}/${key}`,
    storage: 'r2',
  };
}

export async function deleteFromR2(key) {
  const cfg = getR2Config();
  if (!cfg.enabled || !key) return;
  const client = getClient(cfg);
  await client.send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
}

export async function uploadImageAuto({ buffer, originalName, contentType, uploadDir }) {
  const cfg = getR2Config();
  if (cfg.enabled) {
    return uploadBufferToR2({ buffer, originalName, contentType });
  }

  // Fallback to persistent local uploads volume when R2 env vars aren't configured
  await fs.mkdir(uploadDir, { recursive: true });
  const ext = path.extname(originalName || '').toLowerCase() || '.webp';
  const fileName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${sanitizeBaseName(originalName)}${ext}`;
  const fullPath = path.join(uploadDir, fileName);
  await fs.writeFile(fullPath, buffer);
  return {
    key: fileName,
    url: `/uploads/${fileName}`,
    storage: 'local',
  };
}
