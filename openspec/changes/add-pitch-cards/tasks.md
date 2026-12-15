# Tasks

## 1. Spike: draw the four mockups with the engine

- [x] 1.1 Add `satori` and `@resvg/resvg-wasm` as devDependencies (ask before adding, per AGENTS.md) and add the nine font files to `assets/fonts/`; verify `pnpm install` succeeds and the fonts' format loads in Satori, converting them if Satori cannot read the shipped format
- [x] 1.2 In a throwaway script outside `src/`, rewrite `docs/pitch-cards/src/a-brief.html`, `b-before-after.html`, `c-scorecard.html` and `d-banner.html` as Satori components and draw each to a 1920 pixel wide PNG; verify four PNGs exist
- [x] 1.3 Put each drawn PNG beside its `docs/pitch-cards/*.png` mockup in a side-by-side image and note every detail that differs (such as `color-mix()` swapped for a plain colour); verify a comparison image exists for each of the four layouts
- [x] 1.4 Measure bundle growth of `dist/cli.js` plus the `.wasm` file, and the draw time per card; verify both numbers are written in the spike report
- [x] 1.5 STOP and show the user the side-by-side images, the differences and the measurements. If any layout falls short, ask the user to decide before any later task starts (Q-20). Verify the user has said to go on

## 2. Card model and fit rules

- [x] 2.1 Add `src/shared/pitch.ts` with JSDoc: the card schema, the nine card blocks, per-field length limits, the layouts and `layoutFit`; verify `src/shared/pitch.test.ts` covers the frame, each layout's block counts, a block outside the card set, an over-limit field naming its limit, and the fit result for each layout
- [x] 2.2 Add `src/shared/pitchCatalog.ts` and register it in `BLOCKS_DOCS` in `src/shared/blocksDoc.ts`; verify `src/shared/blocksDoc.test.ts` renders the card block reference
- [x] 2.3 Run `pnpm generate:blocks-doc` to write `skills/planroom-pitch/references/card-blocks.md` and never edit it by hand; verify the file lists all nine card blocks
- [x] 2.4 Add the `pitch` session kind to `src/shared/state.ts`, pitch events and page requests to `src/shared/events.ts`, the `planroom_pitch` input to `src/shared/tools.ts`, and the `pitchCard` flag to `proposal.accept` and `ask.done`; verify `state.test.ts` and `events.test.ts` cover a pitch in the pitch kind, a pitch event refused in a plan, an old session loading unchanged and the flag on both closing events

## 3. Drawing engine and layouts

- [x] 3.1 Add `src/server/pitch/draw.ts` with JSDoc: lay out with Satori and paint with resvg-wasm at 2x, light theme only, with the bundled fonts, and load the `.wasm` from beside `dist/cli.js`; verify `draw.test.ts` draws a card to a PNG that is 1920 pixels wide
- [x] 3.2 Add the four layout components in `src/server/pitch/layouts/` from `docs/pitch-cards/src/`, registered by layout name, and the card block components they use; verify a test draws every layout with every card block and no text is cut off at its limit
- [x] 3.3 Draw the page preview and the PNG from one function and name the part under a point from the drawing's own part boxes (D16); verify tests show the preview and PNG share one drawing, a point on the ask names the ask and a point on the margin names nothing
- [x] 3.4 Add the `.wasm` file and `assets/fonts/` to the build and to `files` in `package.json`; verify `pnpm build` writes the `.wasm` beside `dist/cli.js` and `dist/cli.js` stays free of runtime dependencies

## 4. The ~/Planroom library

- [x] 4.1 Add `src/server/library.ts` with JSDoc: names `<YYYY-MM-DD> <repo> <slug>`, the home folder injected, temp-file-then-rename writes and replace-not-version; verify `library.test.ts` covers two repos with one change name, a second export replacing the first, the first date being kept, a source written beside its PNG and a simulated crash leaving no half file
- [x] 4.2 Add the plan copy to `library.ts`: the change folder or Markdown plan plus `write-up.html`, copied without the write-up when none was saved; verify tests cover an OpenSpec plan, a Markdown plan and a plan with no saved write-up

## 5. The planroom-pitch server and the quick path

- [x] 5.1 Add the `--pitch` flag in `src/cli.ts` and the pitch server and tools in `src/server/mcp.ts`, with opening and reopening in `src/server/session.ts`, events in `src/server/agentApply.ts` and records under `.planroom/pitches/<id>/`; verify `mcp.test.ts` shows `planroom_pitch` and the shared tools and no plan-only tools, and a reopened card keeps its comments
- [x] 5.2 Add `src/server/pitch/clipboard.ts` with an adapter per operating system and the browser fallback; verify `clipboard.test.ts` uses injected fakes for macOS, Linux with `xclip`, Linux with `wl-copy`, Windows and no tool at all
- [x] 5.3 Add the quick path (`quick: true`): draw, file in `~/Planroom/`, copy and return the path; verify a test covers the clipboard success, the fallback that opens the PNG and the returned path

## 6. The draft page

- [x] 6.1 Add `src/ui/pitch/` with the card preview from the card SVG, with the card routes in `src/server/http.ts`; verify `pitch.test.tsx` (jsdom) shows the preview for a card
- [x] 6.2 Add numbered pins on the card, with the part name, and send them to the agent through `pageApply.ts`; verify tests cover a pin on the ask, a pin on the margin and the agent receiving the comment, spot and part
- [x] 6.3 Add the four layout buttons, greyed out with the `needs` text and a Fill it button; verify tests cover switching, a greyed layout and Fill it sending a request and the card redrawing on the agent's reply
- [x] 6.4 Add Copy and Download, which file the card, with the page staying open; verify tests cover a first export, an export after a change replacing the file and the session staying open
- [x] 6.5 Wire the pitch page into `src/ui/components/Shell.tsx`; verify dark mode still shows the card light
- [x] 6.6 Let every layout pick its blocks from the card's one list with `layoutBlocks` (D15, changed 15 Dec 2026), and tell the agent to write for every layout on the page; verify tests cover each layout's blocks, a card filling all four layouts, and the page's "Shows 2 of 3 blocks" hint

## 7. Plan copies and the tick box

- [x] 7.1 Build the write-up HTML on submit in `src/ui/writeup/` and save it with the plan's records; verify tests show it saved on submit and replaced on a second submit
- [x] 7.2 On `proposal.accept`, copy the plan into `~/Planroom/` in `src/server/pageApply.ts`; verify `proposal.test.ts` covers the copy, a second accept replacing it and a plan accepted with no write-up
- [x] 7.3 Add the "Also make a pitch card" tick box in `src/ui/proposal/ReviewPanel.tsx` and `src/ui/ask/`, sending `pitchCard`; verify UI tests cover ticked, clear and the flag reaching the agent on both closing events

## 8. Skills and install

- [x] 8.1 Write `skills/planroom-pitch/SKILL.md`: when to make or offer a card, never make one unasked, how to pick the layout from the table in the design, plain words for a senior in a hurry with one decision, and when to take the quick path; verify the skill links `references/card-blocks.md`
- [x] 8.2 Update `skills/planroom/SKILL.md` and `skills/planroom-ask/SKILL.md` to start `planroom-pitch` when `pitchCard` is set and to say so when it is off; verify each names the flag
- [x] 8.3 Register `planroom-pitch` in `src/server/install.ts`, link its skill and remove both on uninstall, leaving `~/Planroom/` alone; verify `install.test.ts` covers four servers, the linked skill, uninstall removing both and the library staying

## 9. Ops and rollout

- [x] 9.1 Run `pnpm build`, then check a card end to end through `claude mcp` and a browser: a draft page, a pin, a layout switch, Fill it, Copy and Download, and `~/Planroom/` holding the files
- [x] 9.2 Run `planroom install` and check the fourth server and the skill appear, then `planroom uninstall` and check they go
- [ ] 9.3 Check the quick path on macOS, and on Linux without `xclip` or `wl-copy` check the PNG opens in a browser
- [ ] 9.4 Release the new version of the package, with a note that users run `planroom install` again to get `planroom-pitch`

## 10. Tests

- [x] 10.1 Add an end-to-end test in `src/server/planroom.e2e.test.ts` style: open a pitch, pin, export, reopen from `~/Planroom/` (home injected), and verify every step passes
- [x] 10.2 Add a test that packs the package and draws a card from the packed files, so a missing `.wasm` or font file fails; verify the test fails when the `.wasm` is removed from `files`

## 11. Verify

- [x] 11.1 Run the validation steps in AGENTS.md in order (lint, typecheck, test) and verify all three pass
- [x] 11.2 Run `pnpm exec openspec validate add-pitch-cards --strict` and verify it passes
