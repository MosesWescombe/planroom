# Design

## Context

See proposal.md for why. Planroom today ships as one dependency-free `dist/cli.js` (built by `vite.cli.config.mts`) beside the built page in `dist/ui`. It has three session kinds (plan, ask, review). The server picks the kind from a flag (`--ask`, `--review`) and `planroom install` registers one MCP server per kind. The page has no image export, loads its fonts from Google Fonts, and the write-up HTML export (`src/ui/exportHtml.tsx`) can only be built while the write-up is on screen.

The designs this change builds from are the mockups in `docs/pitch-cards/` (`a-brief.png`, `b-before-after.png`, `c-scorecard.png`, `d-banner.png`, `e-blocks.png`, `f-layouts.png`) and their HTML sources in `docs/pitch-cards/src/` (`a-brief.html`, `b-before-after.html`, `c-scorecard.html`, `d-banner.html`, `e-blocks.html`, `f-layouts.html`, `card.css`). These HTML files are the source for the four layout components and for the card blocks. `card.css` holds the light theme tokens copied from `src/ui/theme.ts`.

Constraints: Node >=24, pnpm, no new runtime dependencies (new libraries go in devDependencies and are bundled), and the AGENTS.md rules (no em dashes, JSDoc, colocated Vitest tests, Biome).

## Goals / Non-Goals

**Goals:**
- One card model, drawn once, used by the page preview, the PNG and the quick path.
- A card pipeline that works with no browser and no network.
- Follow Ask's existing pattern for a new session kind, so the new kind needs no new architecture.
- Pick established patterns: a layout registry (Strategy) keyed by layout name, so each layout is a pure function from card to drawing; a clipboard adapter per operating system (Adapter) behind one `copyImage` function; a library module (Repository) that owns every path under `~/Planroom/`.

**Non-Goals:**
- Attaching cards to Jira or Azure DevOps tickets. The agent's own tools can do that, and Planroom has no ticket code.
- Listing cards in the plan browser, sorting `~/Planroom/` by repo, or keeping versions.
- Changing the page's own fonts. Only cards use the bundled fonts.
- Making plans produce cards by themselves. A card comes before planning; the tick box only starts a card when the user asks.
- Copying plans accepted before this change.

## Decisions

### D1. Draw cards with Satori and resvg-wasm (Q-13)

Layouts are written once as components. Satori lays a component out as an SVG, with text as shapes, and resvg-wasm paints the SVG into a PNG at 2x. Satori's engine is inlined in its JavaScript and bundles into `dist/cli.js`. The resvg `.wasm` file ships beside it in `dist/` and is added to `files` in `package.json`. Both libraries are devDependencies, so Planroom still installs with no runtime dependencies.

Rejected: Chrome through `playwright-core`. It matches the mockups exactly but needs Chrome installed, adds about 14 MB and cannot be folded into one file. Rejected: Chrome's own screenshot command. It is the cheapest build but leans on an undocumented 2x setting and has the same Chrome gap. Both fail the quick path over SSH or on a build machine.

### D2. The first task is a spike, and a shortfall stops work (Q-20)

The spike draws the four mockups, compares each side by side with `docs/pitch-cards/*.png`, and measures bundle growth and time per card. If a layout falls short, work stops and the user decides, with the side-by-side pictures.

Rejected: adapting the designs to the engine without asking. It keeps work moving but hides trades the user wants to see. Rejected: switching to Playwright on a shortfall. It changes how Planroom ships, so it is the user's call.

### D3. Bundle the three font families and hand them to Satori (Q-13)

Newsreader, IBM Plex Sans and IBM Plex Mono, weights 400 to 600, ship in `assets/fonts/` (about 210 KB, SIL Open Font License) so every machine draws the same card. Satori reads TTF, OTF and WOFF and, as far as known, not WOFF2, so the spike confirms the format and converts the nine files if needed.

Rejected: loading fonts from Google Fonts as the page does. It needs the network and can differ between machines.

### D4. A new `pitch` session kind with its own server and skill (Q-15, Q-5)

`planroom-pitch` follows Ask's pattern: a `--pitch` flag, four tools (`planroom_pitch`, `planroom_emit`, `planroom_wait`, `planroom_state`), a page, and records in the repo under `.planroom/pitches/<id>/`. The finished card goes to `~/Planroom/`. Pitch events and block types are refused in the other kinds.

Rejected: adding card tools to `planroom` or `planroom-ask`. The user could then not turn pitch cards off alone. Rejected: a skill only, with no server, because the draft page needs a session, events and a wait.

### D5. A draft page and a quick path with no page (Q-6, Q-10)

The default is a draft page: pins, layout buttons, Copy and Download. The quick path (`planroom_pitch` with `quick: true`) draws the PNG, files it, copies it to the clipboard and returns the path, with no page.

Rejected: only a PNG shown in chat. It has no pins and no layout comparison. Rejected: a slim page with a Copy button for the quick path. A browser only lets a page write to the clipboard after a click, so it still needs a tab and a click, while the engine already draws without one.

### D6. Clipboard through one adapter per operating system, falling back to the browser (Q-10, Q-21)

`copyImage` uses a built-in command on macOS, `xclip` or `wl-copy` on Linux and PowerShell on Windows. When none works it opens the PNG in a browser and the quick path still saves the PNG and returns its path.

Rejected: failing when the clipboard is empty-handed. The user would lose the card on a headless machine.

### D7. Offer a card, never make one unasked (Q-7)

The skill tells the agent to make a card when asked and to offer one when it spots an idea. Nothing is made without a yes.

Rejected: only when asked, since ideas found in passing get lost. Rejected: automatic cards, which cost time on ideas the user would park.

### D8. Cards leave through the page, not through ticket code (Q-8)

Copy and Download are the exits. Planroom adds no Jira or Azure DevOps upload.

Rejected: uploading in Planroom. The agent already has ticket tools, and Planroom has no code that touches tickets.

### D9. One visible folder, `~/Planroom/`, with flat date, repo and title names (Q-11, Q-22, Q-26)

`src/server/library.ts` owns the folder. The home folder is injected so tests never touch the real one. Names are `<YYYY-MM-DD> <repo> <slug>`, where the repo is the repo folder's name and the date is the first export or accept, kept in session state so a later export replaces the same name. Writes go to a temp file and are renamed, as the store does.

Rejected: `~/Documents/Planroom/`, which can sync to iCloud. Rejected: the hidden state folder, which is hard to find. Rejected: subfolders by repo, because the user wants one folder, so the name carries the repo.

### D10. Copy accepted plans with a readable write-up (Q-12, Q-23)

On accept, the plan's files and the saved write-up HTML go into a folder named like a card. The page builds the HTML with the existing `buildHtml` when the user submits, while the write-up is on screen, and sends it to the server, which keeps it in the plan's `.planroom/`.

Rejected: cards only, links to plans, files only and HTML only. Links break when a repo moves, and either half alone loses the diagrams and decisions or the files an agent works from. Rejected: building the HTML on the server at accept time, because it needs the React page, which is not running.

### D11. Replace copies, never version them (Q-24)

Exporting or accepting again overwrites the copy. History stays in the repo and git.

Rejected: keeping versions, which grows the folder and splits "the latest" across names.

### D12. Reopen from the card's saved source (Q-25)

Each card's source sits beside its PNG and records the repo and session. `planroom_pitch` can open a card from its source; reopening in the same repo brings back its comments.

Rejected: a PNG only, which an agent cannot edit.

### D13. Card blocks are their own small set (Q-17)

`stats`, `beforeAfter`, `delta`, `flow`, `code`, `options`, `affects`, `unknowns` and `phases`, in `src/shared/pitch.ts`, with their own catalog (`src/shared/pitchCatalog.ts`) that generates `skills/planroom-pitch/references/card-blocks.md`. The catalog is added to `BLOCKS_DOCS` in `src/shared/blocksDoc.ts`, so `pnpm generate:blocks-doc` writes it. The generated file is never edited by hand.

Rejected: reusing the write-up blocks. They are built for a scrolling page and do not fit a fixed box.

### D14. Always light, 1920 pixels wide (Q-18)

Cards ignore the page theme. A light card keeps its own background in light and dark ticket views, and 2x keeps text sharp when a ticket shrinks it.

Rejected: following the page theme, which would make the same card look different between exports.

### D15. Every layout picks its blocks from one list, and a missing part has a Fill it button (Q-16)

`layoutBlocks(card, layout)` picks the blocks each layout shows from the card's one list. The brief shows them all, the before and after shows its before and after block and the first other block, the scorecard shows the first two, and the banner shows none. `layoutFit(card, layout)` returns `{ ok: true }` or `{ ok: false, needs }`, and checks only what a layout cannot draw without: two blocks for the brief, a before and after block, and an evidence number and one block for the scorecard. The banner always fits.

On the page, the agent writes enough for every layout the change allows, so every layout button works and switching never drops a block. A layout the card still cannot fill is greyed out and shows `needs`; Fill it sends a request to the agent. The quick path needs only its own layout.

Changed on 15 December 2026, after the first test pitch: Fill it on the banner had to drop every block, which greyed out the other three layouts. The agent still leaves a layout greyed when the change has nothing honest for it, such as a before and after for a new feature.

Rejected: a block list for each layout, which makes the agent keep up to four lists in step. Rejected: drawing a half-filled layout, which misleads about the real result.

### D16. Comment with a pin, and name the part from the layout's own boxes (Q-19)

The page shows the card as a picture. A click drops a numbered pin, reusing the pin drawing the image block already has. To name the part, the drawing marks each part of the card, and Satori reports every element's box from the same layout pass that draws the PNG (`onNodeDetected`). The part under the pin is the smallest marked box that holds it. Same pass and same positions mean the boxes always match the card.

Changed in implementation: the plan drew the layout a second time with every part in its own flat colour and read the colour at the pin. The boxes give the same answer from the one drawing, with no second draw and no colour that anti-aliasing can blur.

Rejected: a list of parts beside the card. It is exact but a step removed from the picture, and the agent can see the picture anyway.

### D17. Limits are refused, never cut (no question; from the write-up's limits callout)

Each field has a max length sized to its layout in the zod schema. A card over a limit is refused with the field and limit named, so the agent shortens it.

Rejected: truncating or shrinking text, which hides content on a fixed-size layout.

### D18. The tick box travels on the closing event

The `pitchCard` flag rides `proposal.accept` and `ask.done`, because the plan and ask pages close on that click and a later button has nowhere to send it. The `planroom` and `planroom-ask` skills tell the agent to start `planroom-pitch` when the flag is set, passing the change id or ask id. Cards still come before planning (Q-4): this path is for when the plan came first.

Rejected: a separate button after the plan closes, since the page is read-only by then.

## Risks / Trade-offs

- [The engine cannot draw a design detail, such as `color-mix()`] -> Spike first, replace with plain colours from the theme tokens, and stop to ask when a whole layout falls short (Q-20).
- [Satori cannot read the shipped font format] -> The spike checks it and converts the fonts if needed.
- [Text runs past a fixed layout] -> Length limits per field; refuse, never cut.
- [Clipboard fails on Linux or Windows] -> Open the PNG in the browser and give the path.
- [The `.wasm` file is missing from the package] -> A test draws a card from the packed package.
- [The part under a pin is named wrongly] -> The part boxes come from the same layout pass as the picture, and the agent also sees the picture.
- [The package grows by several MB] -> The spike measures the growth before anything else is built.
- [The write-up HTML is stale if the user accepts without submitting again] -> It is saved on each submit, and a plan with no saved write-up is copied without one.

## Migration Plan

- Existing sessions load unchanged; the `pitch` kind is added to the allowed kinds and nothing is rewritten.
- Plans accepted before this change are not copied into `~/Planroom/`.
- Users run `planroom install` again to get the `planroom-pitch` server and skill.
- Rollback: turn off or uninstall `planroom-pitch`. `~/Planroom/` is left in place.

## Open Questions

None outstanding
