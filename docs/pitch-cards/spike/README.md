# Pitch card spike: results

**Status:** all four layouts draw with Satori and resvg-wasm and match their mockups. No layout falls short. Work on group 2 waits for Moses to say go on (task 1.5 in `openspec/changes/add-pitch-cards/tasks.md`).

Spike run on 14 December 2026 with satori 0.64.3, @resvg/resvg-wasm 2.6.2 and Node 24.17, on an Apple M5 Pro.

## The four layouts side by side

Each image shows the mockup drawn by Chrome, the same card drawn by the spike, and the pixels that differ in red. A pixel "differs visibly" when a colour channel is off by more than 40 of 255, and "a lot" when it is off by more than 120.

| Layout | Comparison | Differs visibly | Differs a lot |
| --- | --- | --- | --- |
| Brief | [compare-a-brief.png](compare-a-brief.png) | 2.31% | 1.12% |
| Before and after | [compare-b-before-after.png](compare-b-before-after.png) | 2.78% | 1.79% |
| Scorecard | [compare-c-scorecard.png](compare-c-scorecard.png) | 2.51% | 1.23% |
| Banner | [compare-d-banner.png](compare-d-banner.png) | 3.38% | 2.36% |

Every box, border, colour and gap lands on the same pixel. The red is all text edges.

## What differs

1. **Serif headings are a touch wider or narrower.** Chrome draws Newsreader at the exact optical size (a font axis that tunes letter shapes to the text size). Satori only draws static fonts, so every card uses the size 36 cut. Text at 22 to 34 pixels drifts by a few pixels along a line. Three more cuts from Google Fonts (snapped to 22 to 23, 25 and 29 to 34) brought the banner to 2.01% and before and after to 2.08%, but the scorecard title still drifts. The drift isn't visible without the red overlay, so the nine planned font files stay.
2. **Text further down a block sits 1 to 3 pixels higher or lower.** Satori rounds each line height to whole pixels, as its README says. The rounding adds up over several lines.
3. **Small text is smoothed slightly differently**, mostly the light text on the scorecard's dark panel. resvg's anti-aliasing is not Chrome's.

Everything else draws as in Chrome: `color-mix()`, `::before` bullets and markers, grid, dashed borders, inline code and bold inside wrapped text, inline SVG icons with `currentColor`, and the kind colour edge.

## Measurements

### Draw time per card

Painting with resvg takes about 85% of each draw. The first draw in a process also parses the fonts.

| Layout | First draw (layout + paint) | Later draws (layout + paint) | PNG size |
| --- | --- | --- | --- |
| Brief | 103 + 217 ms | 23 + 159 ms | 253 KB |
| Before and after | 18 + 119 ms | 14 + 118 ms | 161 KB |
| Scorecard | 17 + 92 ms | 14 + 95 ms | 167 KB |
| Banner | 7 + 35 ms | 6 + 35 ms | 68 KB |

Once per process: 27 ms to import the code and 13 ms to start the resvg `.wasm`. A quick-path card (one draw in a fresh process) takes about 0.4 seconds for the brief.

### Package growth

Measured by bundling an entry that imports only `satori` and `@resvg/resvg-wasm` with the CLI's Vite settings. The JavaScript figure includes Satori's own dependencies.

| Piece | On disk | In the npm tarball (gzip) |
| --- | --- | --- |
| Satori and resvg JavaScript, added to `dist/cli.js` | 2.19 MB | 0.74 MB |
| resvg `.wasm`, beside `dist/cli.js` | 2.48 MB | 0.95 MB |
| Nine WOFF fonts in `assets/fonts/` | 0.61 MB | 0.59 MB |
| **Total added** | **5.28 MB** | **2.28 MB** |

Today `dist/cli.js` is 2.11 MB and the package is 9.20 MB unpacked, 2.59 MB as a tarball. With pitch cards, `dist/cli.js` grows to about 4.3 MB and the package to about 14.5 MB unpacked (+57%), 4.9 MB as a tarball (+88%).

Satori's standalone build with its `layout.wasm` as a separate file would add 2.02 MB (0.67 MB gzip) instead of 2.19 MB (0.74 MB). That saves 0.17 MB for one more file to ship, so the plan's inlined build (design D1) stays.

## What this changes for later tasks

- **Layouts (task 3.2) can keep the mockups' CSS.** Satori 0.64 reads `<style>` stylesheets with selectors, `::before`, CSS variables, grid and `color-mix()`. The spike used `card.css` and each mockup's own `<style>` unchanged and rewrote only the markup as JSX.
- **The font risk is closed.** Satori reads TTF, OTF, WOFF and WOFF2. The fonts are static WOFF files per weight from Google Fonts, Newsreader at optical size 36, with their SIL Open Font License files in `assets/fonts/`.
- **No React on the server.** Satori has its own JSX runtime (`satori/jsx`).
- **A card can be sized to its content.** Satori works out the height when none is given, so fixed layout heights are optional.
- **The colour map for pins (task 3.3) could be a second stylesheet** over the same markup, since attribute selectors are supported. This is not tested yet.

## How to run it again

The spike code is throwaway and is not committed. It lived in `spike/pitch-cards/`: `layouts.tsx` (the four mockups as JSX), `draw.tsx` (draws and times them) and `compare.html` (builds these images). From the repo root:

1. Bundle the spike with the CLI's settings.

    ```bash
    pnpm exec vite build --config spike/pitch-cards/vite.config.mts
    ```

2. Draw the four cards into `spike/pitch-cards/out/` and print the timings.

    ```bash
    node spike/pitch-cards/out/draw.js
    ```

3. Open `spike/pitch-cards/compare.html#a-brief` in headless Chrome with `--allow-file-access-from-files` to build each comparison.
