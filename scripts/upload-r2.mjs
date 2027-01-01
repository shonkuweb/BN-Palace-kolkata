import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getR2Config, uploadBufferToR2 } from '../server/r2.js';

const IMAGES_DIR = path.resolve('public/images');
const MANIFEST_PATH = path.resolve('server/r2-manifest.json');

const MIME_BY_EXT = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

async function main() {
  const cfg = getR2Config();
  if (!cfg.enabled) {
    console.error('Missing Cloudflare R2 credentials in environment (.env).');
    process.exit(1);
  }

  const entries = (await fs.readdir(IMAGES_DIR)).filter((f) =>
    /\.(webp|jpg|jpeg|png)$/i.test(f),
  );
  entries.sort();

  const manifest = {};
  console.log(`Uploading ${entries.length} optimized hotel assets to R2 bucket "${cfg.bucket}" under "${cfg.prefix}/"...`);

  for (const filename of entries) {
    const filePath = path.join(IMAGES_DIR, filename);
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(filename).toLowerCase();
    const res = await uploadBufferToR2({
      buffer,
      originalName: filename,
      contentType: MIME_BY_EXT[ext] || 'application/octet-stream',
      keyOverride: filename,
    });
    manifest[filename] = res.url;
    console.log(`  OK  ${filename} -> ${res.url} (${Math.round(buffer.length / 1024)} KB)`);
  }

  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`\nSaved public URL manifest to ${MANIFEST_PATH}`);
}

main().catch((err) => {
  console.error('R2 upload failed:', err.message);
  process.exit(1);
});
