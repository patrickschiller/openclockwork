// Reproducible rendering of the OpenClockwork brand assets.
//
// The canonical geometry lives in assets/brand/openclockwork-mark.svg and is
// used verbatim; this script only frames it (transparent mark, white-tile app
// icon) and rasterises it with headless Chromium plus pngjs validation. No
// additional dependencies are introduced.
//
// Usage: node ops/render-brand-assets.mjs   (or: pnpm brand:render)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pw from '@playwright/test';
import { PNG } from 'pngjs';

const { chromium } = pw;

const ROOT = join(import.meta.dirname, '..');
const CANONICAL_SVG = join(ROOT, 'assets', 'brand', 'openclockwork-mark.svg');
// The approved mark nearly fills its 40x40 frame; inset it onto the white
// tiles so OS icon masks and small favicon sizes never clip the strokes.
const MARK_INSET = 'translate(5.6 5.6) scale(0.72)';

const OUTPUTS = {
  brandPng: join(ROOT, 'assets', 'brand', 'openclockwork-mark.png'),
  apiPng: join(
    ROOT,
    'apps',
    'api',
    'src',
    'assets',
    'brand',
    'openclockwork-mark.png',
  ),
  pwa192: join(ROOT, 'apps', 'web', 'public', 'pwa-192.png'),
  pwa512: join(ROOT, 'apps', 'web', 'public', 'pwa-512.png'),
  appleTouch: join(ROOT, 'apps', 'web', 'public', 'apple-touch-icon.png'),
  favicon: join(ROOT, 'apps', 'web', 'public', 'favicon.ico'),
};

function canonicalPaths() {
  const svg = readFileSync(CANONICAL_SVG, 'utf8');
  const paths = svg.match(/<path[^>]*\/>/g) ?? [];
  if (paths.length !== 2 || !svg.includes('viewBox="0 0 40 40"')) {
    throw new Error(
      'The canonical brand mark must keep the approved 40x40 two-path geometry',
    );
  }
  return paths;
}

// Transparent variant: the canonical mark itself, sized in pixels.
function transparentSvg(size) {
  return readFileSync(CANONICAL_SVG, 'utf8').replace(
    '<svg ',
    `<svg width="${size}" height="${size}" `,
  );
}

// White-tile variant: full-bleed white square with the inset mark.
function tiledSvg(paths, size) {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" ' +
    `width="${size}" height="${size}" role="img" aria-label="OpenClockwork">` +
    '<rect width="40" height="40" fill="#FFFFFF"/>' +
    `<g transform="${MARK_INSET}">${paths.join('')}</g>` +
    '</svg>'
  );
}

function validatePng(buffer, size, { background }) {
  const png = PNG.sync.read(buffer);
  if (png.width !== size || png.height !== size) {
    throw new Error(
      `Rendered ${png.width}x${png.height}, expected ${size}x${size}`,
    );
  }
  const pixel = (x, y) => {
    const index = (png.width * y + x) << 2;
    return [
      png.data[index],
      png.data[index + 1],
      png.data[index + 2],
      png.data[index + 3],
    ];
  };
  const corner = pixel(1, 1);
  if (background === 'white') {
    if (
      corner[0] !== 255 ||
      corner[1] !== 255 ||
      corner[2] !== 255 ||
      corner[3] !== 255
    ) {
      throw new Error(
        `Expected an opaque white corner, got ${corner.join(',')}`,
      );
    }
  } else if (corner[3] !== 0) {
    throw new Error(`Expected a transparent corner, got ${corner.join(',')}`);
  }
  let dark = false;
  for (let index = 0; index < png.data.length; index += 4) {
    if (
      png.data[index + 3] > 128 &&
      png.data[index] + png.data[index + 1] + png.data[index + 2] < 120
    ) {
      dark = true;
      break;
    }
  }
  if (!dark) throw new Error('The rendered mark contains no black strokes');
}

// PNG-in-ICO container (Vista+); browsers read the embedded PNG frames.
function packIco(frames) {
  const count = frames.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  let offset = header.length;
  frames.forEach((frame, index) => {
    const entry = header.subarray(6 + index * 16, offset);
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 0);
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(frame.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += frame.png.length;
  });
  return Buffer.concat([header, ...frames.map((frame) => frame.png)]);
}

async function render(browser, size, { tiled }) {
  const svg = tiled ? tiledSvg(canonicalPaths(), size) : transparentSvg(size);
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  try {
    await page.setContent(
      '<!doctype html><html><head><style>html,body{margin:0;padding:0;}</style></head>' +
        `<body>${svg}</body></html>`,
    );
    return await page.screenshot({ omitBackground: !tiled });
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch();
  try {
    const frames = [];
    const jobs = [
      { file: OUTPUTS.brandPng, size: 1024, tiled: false },
      { file: OUTPUTS.apiPng, size: 256, tiled: false },
      { file: OUTPUTS.pwa192, size: 192, tiled: true },
      { file: OUTPUTS.pwa512, size: 512, tiled: true },
      { file: OUTPUTS.appleTouch, size: 180, tiled: true },
    ];
    for (const job of jobs) {
      const png = await render(browser, job.size, { tiled: job.tiled });
      validatePng(png, job.size, {
        background: job.tiled ? 'white' : 'transparent',
      });
      mkdirSync(join(job.file, '..'), { recursive: true });
      writeFileSync(job.file, png);
      console.log(
        `wrote ${job.file} (${job.size}px, ${job.tiled ? 'black on white' : 'black on transparent'})`,
      );
    }
    for (const size of [16, 32, 48]) {
      const png = await render(browser, size, { tiled: true });
      validatePng(png, size, { background: 'white' });
      frames.push({ size, png });
    }
    writeFileSync(OUTPUTS.favicon, packIco(frames));
    console.log(`wrote ${OUTPUTS.favicon} (16/32/48px PNG frames)`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
