/**
 * Generates the PWA icon set in public/ from the 2048px master
 * public/snapmap-icon.png: 192/512 any-purpose, 512 maskable (safe-zone
 * padded), 180 apple-touch-icon, and the iOS startup image.
 * Runs as part of `npm run build`; outputs are gitignored.
 */
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'public', 'snapmap-icon.png');
const BG = { r: 8, g: 10, b: 13, alpha: 1 };

async function main() {
  let sharp;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    if (existsSync(join(root, 'public', 'snapmap-icon-512.png'))) return;
    console.error('sharp is required to generate PWA icons (npm install).');
    process.exit(1);
  }
  const out = (name) => join(root, 'public', name);
  await sharp(source).resize(192, 192).png().toFile(out('snapmap-icon-192.png'));
  await sharp(source).resize(512, 512).png().toFile(out('snapmap-icon-512.png'));
  await sharp(source).resize(180, 180).png().toFile(out('apple-touch-icon.png'));
  // Maskable: artwork inside the ~80% safe zone on the app background.
  const inner = await sharp(source).resize(410, 410).png().toBuffer();
  await sharp({ create: { width: 512, height: 512, channels: 4, background: BG } })
    .composite([{ input: inner, left: 51, top: 51 }]).png().toFile(out('snapmap-icon-maskable-512.png'));
  const splashIcon = await sharp(source).resize(512, 512).png().toBuffer();
  await sharp({ create: { width: 1320, height: 2868, channels: 4, background: BG } })
    .composite([{ input: splashIcon, left: 404, top: 1178 }]).png().toFile(out('apple-touch-startup-image.png'));
}

main().catch((e) => { console.error(e); process.exit(1); });
