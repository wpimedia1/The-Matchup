// Development asset build. Sharp is supplied by the pinned Wrangler toolchain.
// Keep the originals and aspect ratios. Only the encoded delivery sizes change.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const asset = name => fileURLToPath(new URL('../public/assets/' + name, import.meta.url));
for (const sport of ['nba', 'nfl']) {
  for (const width of [900, 1440]) {
    const output = 'stadium-' + sport + '-' + width + '.webp';
    const result = await sharp(asset('stadium-' + sport + '.png'))
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 70, effort: 6 })
      .toFile(asset(output));
    if (result.width !== width || result.height * 3 !== width) throw new Error('Unexpected stadium dimensions');
    console.log(output, result.size);
  }
}
