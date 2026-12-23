// Contract checks for the committed OpenClockwork brand assets. These keep the
// approved W-hand geometry, the pure-black foreground and the white icon
// backings verifiable without a browser; run via `pnpm nx run api-e2e:test-ops`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';

const ROOT = join(import.meta.dirname, '..');
// The exact approved geometry: open clock ring plus W-shaped hand.
const RING =
  'M15.05 4.26A16.5 16.5 0 1 0 33.25 29.84M24.95 4.26A16.5 16.5 0 0 1 33.9 11.1';
const HAND = 'M20 .75V19.3l5.15 5.35 4.1-5.55 4.4 5.55L37.8 14';
const LEGACY_BRANDING =
  /#0755AD|#003D88|#00C7C7|#087BCB|#08D0CE|#00BEBF|#008EA8|#007F99|#FF5B4F|#FF4F46|#FF775F|#FF6A55|#ff551b|#2D97DF|location pin/i;

const read = (relative) => readFileSync(join(ROOT, relative));
const readText = (relative) => read(relative).toString('utf8');

function pixels(png) {
  return (x, y) => {
    const index = (png.width * y + x) << 2;
    return [
      png.data[index],
      png.data[index + 1],
      png.data[index + 2],
      png.data[index + 3],
    ];
  };
}

function assertMark(png, { white }) {
  const at = pixels(png);
  const corner = at(1, 1);
  if (white) {
    assert.deepEqual(
      corner,
      [255, 255, 255, 255],
      'icon corner must be opaque white',
    );
  } else {
    assert.equal(corner[3], 0, 'document mark corner must stay transparent');
  }
  let dark = 0;
  for (let index = 0; index < png.data.length; index += 4) {
    if (
      png.data[index + 3] > 128 &&
      png.data[index] + png.data[index + 1] + png.data[index + 2] < 120
    ) {
      dark += 1;
    }
  }
  assert.ok(dark > 0, 'the mark must contain black strokes');
}

function assertMaskSafe(png) {
  // Maskable/PWA exports keep every stroke inside the central 80% so OS icon
  // masks never clip the approved geometry.
  const margin = 0.1;
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const outside =
        x < png.width * margin ||
        x >= png.width * (1 - margin) ||
        y < png.height * margin ||
        y >= png.height * (1 - margin);
      if (!outside) continue;
      const index = (png.width * y + x) << 2;
      const dark =
        png.data[index + 3] > 128 &&
        png.data[index] + png.data[index + 1] + png.data[index + 2] < 120;
      assert.ok(!dark, `stroke escapes the mask-safe zone at ${x},${y}`);
    }
  }
}

test('canonical mark keeps the exact approved black geometry', () => {
  const svg = readText('assets/brand/openclockwork-mark.svg');
  assert.match(svg, /viewBox="0 0 40 40"/);
  assert.ok(svg.includes(RING), 'approved ring geometry missing');
  assert.ok(svg.includes(HAND), 'approved W-hand geometry missing');
  assert.match(svg, /stroke="#000000"[^>]*stroke-width="5\.6"/);
  assert.match(
    svg,
    /stroke="#000000"[^>]*stroke-width="4\.3"[^>]*stroke-linejoin="miter"/,
  );
  assert.doesNotMatch(svg, LEGACY_BRANDING);
});

test('web app icon tiles the approved geometry in pure black on white', () => {
  const svg = readText('apps/web/public/icon.svg');
  assert.ok(svg.includes(RING), 'approved ring geometry missing');
  assert.ok(svg.includes(HAND), 'approved W-hand geometry missing');
  assert.match(svg, /<rect[^>]*fill="#FFFFFF"[^>]*\/>/);
  assert.match(svg, /stroke="#000000"/);
  assert.doesNotMatch(svg, LEGACY_BRANDING);
});

test('PWA and Apple-touch exports are black on white and mask-safe', () => {
  for (const [file, size] of [
    ['apps/web/public/pwa-192.png', 192],
    ['apps/web/public/pwa-512.png', 512],
    ['apps/web/public/apple-touch-icon.png', 180],
  ]) {
    const png = PNG.sync.read(read(file));
    assert.equal(png.width, size, file);
    assert.equal(png.height, size, file);
    assertMark(png, { white: true });
    assertMaskSafe(png);
  }
});

test('favicon.ico ships multi-resolution PNG frames of the white-backed mark', () => {
  const ico = read('apps/web/public/favicon.ico');
  assert.equal(ico.readUInt16LE(2), 1, 'icon directory type');
  const count = ico.readUInt16LE(4);
  assert.equal(count, 3, 'expected 16, 32 and 48 pixel frames');
  const widths = [];
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const width = ico.readUInt8(entry) || 256;
    widths.push(width);
    const size = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert.equal(
      ico.subarray(offset, offset + 4).toString('latin1'),
      '\x89PNG',
    );
    const png = PNG.sync.read(ico.subarray(offset, offset + size));
    assert.equal(png.width, width);
    assert.equal(png.height, width);
    assertMark(png, { white: true });
  }
  assert.deepEqual(widths, [16, 32, 48], 'multi-resolution frame sizes');
});

test('document exports use the transparent black product mark', () => {
  for (const [file, size] of [
    ['apps/api/src/assets/brand/openclockwork-mark.png', 256],
    ['assets/brand/openclockwork-mark.png', 1024],
  ]) {
    const png = PNG.sync.read(read(file));
    assert.equal(png.width, size, file);
    assert.equal(png.height, size, file);
    assertMark(png, { white: false });
  }
});
