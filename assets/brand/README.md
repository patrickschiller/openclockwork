# OpenClockwork brand mark

`openclockwork-mark.svg` is the canonical, scalable source for the OpenClockwork
logo: the approved W-hand geometry — an open clock ring with a W-shaped hand —
drawn in pure black (`#000000`). It is designed to remain recognizable from a
32 px app-bar icon up to large website artwork.

## Variants

- `openclockwork-mark.svg` / `openclockwork-mark.png` — the transparent product
  mark. Use the SVG for websites, documentation, and interface chrome; use the
  PNG only where SVG is unsupported. Exported documents (working-time PDFs and
  Solo prints) embed the same black mark by default.
- `apps/web/public/icon.svg` — the app icon: the same geometry on a white
  rounded tile, so the pure-black foreground stays visible on dark surfaces
  (kiosk, dark launchers, dark browser tabs). On light surfaces the white
  backing stays unobtrusive.
- `apps/web/public/pwa-192.png`, `pwa-512.png`, `apple-touch-icon.png` and
  `favicon.ico` (16/32/48 px) — black-on-white, full-bleed exports. The mark
  stays inside the central 80 % so operating-system and PWA icon masks never
  clip it.

## Usage

- Use the SVG for websites, documentation, and interface chrome.
- Use `openclockwork-mark.png` only where SVG is unsupported.
- Pair the mark with the written name `OpenClockwork` in accessible HTML instead
  of baking the wordmark into a bitmap.
- Keep clear space around the mark equal to at least one clock-hand width.
- Do not rotate the mark or recolor individual parts; the product foreground is
  always pure black. Never recolor a customer's custom branding.

## Palette

| Role            | Color     |
| --------------- | --------- |
| Mark foreground | `#000000` |
| Icon backing    | `#FFFFFF` |

## Rendering

Every raster export is rendered reproducibly from the exact canonical geometry:

```sh
node ops/render-brand-assets.mjs # or: pnpm brand:render
```

The script frames the approved mark with headless Chromium (already a pinned dev
dependency) and validates each export with pngjs; `ops/brand-assets.test.mjs`
keeps the committed assets honest. The PWA and Apple-touch exports use a white
full-bleed background so the same files are safe for operating-system icon
masks.
