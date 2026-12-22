import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { defaultClothingItems, previewUrl } from '../src/starterClothing.mjs';

// Keep every original URL valid for existing accounts and full-resolution exports.
export async function buildPreviews(publicDir) {
  const items = Object.values(defaultClothingItems).flat();
  await Promise.all(items.map(async ({ image }) => {
    const source = join(publicDir, decodeURIComponent(image));
    const output = join(publicDir, decodeURIComponent(previewUrl(image)));
    await mkdir(dirname(output), { recursive: true });
    await sharp(source)
      .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 })
      .toFile(output);
  }));
}
