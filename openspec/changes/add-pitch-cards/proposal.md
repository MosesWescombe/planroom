# Proposal

## Why

A person with an idea for a change has no quick way to put it in front of a busy senior. A ticket needs one picture that a reader takes in within a minute and answers with "look into it" or "park it". Finished plans also live only inside each repo, with no single place on the machine to find them.

## What Changes

- Add pitch cards: one PNG that pitches one change, in a shared frame and one of four layouts (`brief`, `beforeAfter`, `scorecard`, `banner`), built from a small set of card blocks.
- Add a card drawing engine inside Planroom (Satori and resvg-wasm, with bundled fonts), so the page preview and the PNG are the same drawing and no browser is needed.
- Add a fourth session kind, `pitch`, with its own `planroom-pitch` MCP server and skill: a draft page with pinned comments, layout buttons and copy and download, plus a quick path that copies the PNG to the clipboard with no page.
- Add the `~/Planroom/` library: finished cards with their sources, and a copy of each accepted plan with a readable HTML copy of its write-up. A new copy replaces the old one.
- Save a write-up HTML snapshot when the write-up is submitted, so accepting can copy it.
- Add an "Also make a pitch card" tick box beside "Accept proposal" and "Done"; `proposal.accept` and `ask.done` carry a `pitchCard` flag.
- Register `planroom-pitch` in `planroom install` and remove it in `planroom uninstall`.
- The first task is a spike that draws the four mockups with the engine and stops for a decision if a layout falls short.

## Capabilities

### New Capabilities

- `pitch-cards`: what a pitch card is: its frame, four layouts and fit rules, card blocks, light 2x look and length limits.
- `pitch-card-drawing`: how Planroom draws a card with no browser, shares one drawing between preview and PNG, uses bundled fonts and names the part under a point.
- `pitch-card-sessions`: the `planroom-pitch` session: the draft page, pins, layout buttons, export, the quick path, offering a card, reopening and the tick box on plans and asks.
- `planroom-library`: the `~/Planroom/` folder: what goes in, how names are made, replace-not-version and the plan copy.

### Modified Capabilities

- `planning-sessions`: a session kind can now be `pitch` as well as plan, ask or review.
- `change-proposal-review`: submitting saves a write-up snapshot, and accepting copies the plan to `~/Planroom/` and carries the `pitchCard` flag.
- `tool-installation`: install registers, links and uninstalls the `planroom-pitch` server and skill.

## Impact

- **`src/shared/pitch.ts`, `src/shared/pitchCatalog.ts`**: new card schema, card blocks, layout fit rules and the block catalog for the generated reference.
- **`src/shared/state.ts`, `src/shared/events.ts`, `src/shared/tools.ts`**: the `pitch` kind, pitch events and page requests, the `planroom_pitch` input, and a `pitchCard` flag on `proposal.accept` and `ask.done`.
- **`src/server/pitch/`**: new drawing engine, the four layouts and the clipboard per operating system.
- **`src/server/library.ts`**: new module that owns `~/Planroom/`.
- **`src/server/mcp.ts`, `session.ts`, `agentApply.ts`, `pageApply.ts`, `http.ts`, `install.ts`, `src/cli.ts`**: the `planroom-pitch` server and `--pitch` flag, opening and reopening a pitch, card SVG and PNG routes, the write-up snapshot and the plan copy on accept.
- **`src/ui/pitch/`, `src/ui/components/Shell.tsx`, `src/ui/writeup/`, `src/ui/proposal/ReviewPanel.tsx`, `src/ui/ask/`**: the draft page, the snapshot sent on submit and the tick box.
- **`skills/planroom-pitch/`, `skills/planroom/SKILL.md`, `skills/planroom-ask/SKILL.md`**: the new skill with a generated `references/card-blocks.md`, and the two skills that start a pitch when the flag is set.
- **`assets/fonts/`, `package.json`, `vite.cli.config.mts`**: bundled font files, the `.wasm` file shipped beside `dist/cli.js`.
- **`docs/pitch-cards/`**: the mockups and their HTML sources, the design source for the four layout components.
- **Dependencies**: adds `satori` and `@resvg/resvg-wasm` as devDependencies, both bundled into `dist/cli.js`, plus font files. Planroom still installs with no runtime dependencies, apart from one `.wasm` file in `dist/`.
