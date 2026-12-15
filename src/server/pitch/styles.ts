import type { Layout } from '../../shared/pitch.js';

/**
 * The card's stylesheets, from the mockups in `docs/pitch-cards/src/`: `card.css` for the frame, `e-blocks.html` for
 * the card blocks, and one mockup page per layout. Satori reads them as a `<style>` element, so they stay CSS.
 *
 * Changes from the mockups: no element clips (`overflow: hidden`), so the drawing tests can see text that runs past the
 * card; the fixed heights are gone, so a card grows with its text; and a long word wraps instead of running out of its
 * box, since a drawn card never cuts text off.
 */

/** Planroom's light theme tokens, from `src/ui/theme.ts`, and the frame every layout shares. */
const FRAME_CSS = `
div, span, svg { box-sizing: border-box; }
.root {
    --paper: #f6f4ee;
    --surface: #fffefb;
    --sunken: #efece4;
    --raised: #e9e5db;
    --line: #e2ddd2;
    --line-strong: #cfc8ba;
    --ink: #1d1c1a;
    --ink-2: #4a4740;
    --muted: #6b675e;
    --accent: #2b5a8c;
    --accent-soft: #e6edf5;
    --accent-wash: #f2f6fa;
    --accent-text: #1f4670;
    --agent: #a5561a;
    --agent-soft: #f8ebdd;
    --agent-text: #8a4512;
    --font-display: "Newsreader", serif;
    --font-ui: "IBM Plex Sans", sans-serif;
    --font-mono: "IBM Plex Mono", monospace;
    --feature: #1f4670;
    --feature-bg: #e6edf5;
    --refactor: #6a3279;
    --refactor-bg: #f1e7f3;
    --tooling: #0b5e5e;
    --tooling-bg: #dff0ee;
    --fix: #8a4512;
    --fix-bg: #f8ebdd;
    --process: #5e4800;
    --process-bg: #f5eccf;
    width: 960px;
    display: flex;
    flex-direction: column;
    background: #fffefb;
    font-family: "IBM Plex Sans", sans-serif;
    color: #1d1c1a;
    font-size: 15px;
    line-height: 1.5;
    word-break: break-word;
}
.card {
    width: 960px;
    background: var(--surface);
    position: relative;
}
.card.edge::before {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 6px;
    background: var(--k);
}
.feature { --k: var(--feature); --kbg: var(--feature-bg); }
.refactor { --k: var(--refactor); --kbg: var(--refactor-bg); }
.tooling { --k: var(--tooling); --kbg: var(--tooling-bg); }
.fix { --k: var(--fix); --kbg: var(--fix-bg); }
.process { --k: var(--process); --kbg: var(--process-bg); }
.kind {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px 4px 8px;
    border-radius: 999px;
    background: var(--kbg);
    color: var(--k);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    line-height: 1.2;
    flex: none;
}
.kind svg { width: 14px; height: 14px; }
.meta { font-family: var(--font-mono); font-size: 12.5px; color: var(--muted); }
.title {
    font-family: var(--font-display);
    font-weight: 500;
    font-size: 36px;
    line-height: 1.12;
    letter-spacing: -0.01em;
    color: var(--ink);
}
.pitch { font-size: 17.5px; line-height: 1.5; color: var(--ink-2); }
.label {
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--muted);
}
.points { display: flex; flex-direction: column; gap: 7px; }
.points .pt { display: flex; gap: 11px; font-size: 15.5px; line-height: 1.45; }
.points .dot {
    flex: none;
    margin-top: 9px;
    margin-left: 2px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--line-strong);
}
.pips { display: flex; gap: 3px; flex: none; }
.pips .pip { width: 16px; height: 7px; border-radius: 2px; background: var(--line); }
.pips.impact .pip.on { background: var(--accent); }
.pips.effort .pip.on { background: var(--ink-2); }
.pips.risk .pip.on { background: var(--agent); }
.yes {
    display: flex;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--accent);
    color: #fff;
    align-items: center;
    justify-content: center;
    flex: none;
}
.yes.no { background: var(--agent); }
.chip {
    display: flex;
    align-items: center;
    padding: 3px 9px;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    font-size: 13px;
    color: var(--ink-2);
    background: var(--surface);
    line-height: 1.4;
}
.foot { display: flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--muted); }
.foot .logo { width: 18px; height: 18px; flex: none; }
.foot b { font-weight: 600; color: var(--ink-2); }
.foot .sep { color: var(--line-strong); }
.foot .right { margin-left: auto; font-family: var(--font-mono); }
.top { display: flex; align-items: center; gap: 14px; }
.evidence { display: flex; align-items: center; gap: 14px; }
.evidence .n {
    flex: none;
    font-family: var(--font-display);
    font-size: 34px;
    line-height: 1;
    font-weight: 500;
    color: var(--agent);
}
.evidence .t { font-size: 14px; line-height: 1.35; color: var(--ink-2); }
`;

/** The nine card blocks, from `e-blocks.html`, sized for the wide layouts; the scorecard shrinks some of them. */
const BLOCKS_CSS = `
.stats { display: flex; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.stat { flex: 1 1 0; display: flex; flex-direction: column; padding: 18px 10px 18px 22px; border-left: 1px solid var(--line); }
.stat.first { padding-left: 0; border-left: 0; }
.stat .v { font-family: var(--font-display); font-size: 38px; font-weight: 500; line-height: 1; letter-spacing: -0.01em; }
.stat .l { margin-top: 8px; font-size: 13.5px; color: var(--muted); line-height: 1.4; }

.cols { display: flex; gap: 36px; }
.cols .side { flex: 1 1 0; display: flex; flex-direction: column; }
.cols .label { margin-bottom: 12px; display: flex; align-items: center; gap: 8px; }
.cols .mark { width: 8px; height: 8px; border-radius: 2px; background: var(--line-strong); }
.cols .after .mark { background: var(--k); }
.cols .outcome { margin-top: 12px; display: flex; gap: 12px; align-items: center; font-size: 13.5px; }
.cols .outcome .time { font-family: var(--font-display); font-size: 22px; font-weight: 500; line-height: 1; }
.cols .before .outcome .why { color: var(--agent-text); }
.cols .after .outcome .why { color: var(--k); }

.panels { display: flex; align-items: stretch; }
.panel { flex: 1 1 0; border-radius: 12px; padding: 16px 20px 14px; display: flex; flex-direction: column; }
.panel.now { background: var(--paper); border: 1px solid var(--line); }
.panel.next {
    background: color-mix(in srgb, var(--kbg) 55%, var(--surface));
    border: 1.5px solid color-mix(in srgb, var(--k) 45%, transparent);
}
.panel.next .label { color: var(--k); }
.steps { margin-top: 12px; margin-bottom: 14px; display: flex; flex-direction: column; gap: 8px; }
.step { display: flex; gap: 10px; font-size: 14.5px; line-height: 1.4; }
.step .n {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11.5px;
    font-weight: 600;
    background: var(--raised);
    color: var(--ink-2);
}
.next .step .n { background: var(--k); color: #fff; }
.panel .outcome {
    margin-top: auto;
    padding-top: 12px;
    border-top: 1px dashed var(--line-strong);
    display: flex;
    gap: 16px;
    font-size: 13.5px;
    align-items: center;
}
.panel .outcome .time { flex: none; font-family: var(--font-display); font-size: 22px; font-weight: 500; line-height: 1; }
.now .outcome .why { color: var(--agent-text); }
.next .outcome .why { color: var(--k); }
.arrow { width: 40px; flex: none; display: flex; align-items: center; justify-content: center; }
.arrow .disc {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--ink);
    color: var(--surface);
    display: flex;
    align-items: center;
    justify-content: center;
}

.delta { display: flex; flex-direction: column; gap: 14px; }
.delta .dr { display: flex; flex-direction: column; }
.delta .name { font-size: 13.5px; color: var(--muted); margin-bottom: 4px; }
.delta .bar { display: flex; align-items: center; gap: 10px; font-size: 13px; margin-top: 4px; }
.delta .bar .who { width: 72px; flex: none; color: var(--muted); }
.delta .bar .track { flex: 1; display: flex; }
.delta .bar .fill { height: 12px; border-radius: 3px; background: var(--line-strong); }
.delta .bar.p .fill { background: var(--k); }
.delta .bar .amt { width: 96px; flex: none; font-weight: 600; font-size: 13.5px; }

.flow { display: flex; align-items: center; }
.flow .n {
    position: relative;
    flex: 0 1 auto;
    padding: 9px 12px;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    font-size: 14px;
    line-height: 1.3;
    text-align: center;
    background: var(--surface);
}
.flow .n.new {
    border: 1.5px dashed var(--k);
    background: color-mix(in srgb, var(--kbg) 55%, var(--surface));
    color: var(--k);
    font-weight: 600;
}
.flow .badge {
    position: absolute;
    top: -8px;
    right: -6px;
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.08em;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--k);
    color: #fff;
    line-height: 1.3;
}
.flow .ar { flex: 1 1 18px; min-width: 18px; display: flex; align-items: center; }
.flow .ar .line { flex: 1; height: 1.5px; background: var(--line-strong); }
.flow-note { margin-top: 12px; font-size: 13.5px; color: var(--muted); }

.diff {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding-bottom: 4px;
    font-family: var(--font-mono);
    font-size: 13px;
    line-height: 1.7;
    background: var(--surface);
    display: flex;
    flex-direction: column;
}
.diff .fn {
    padding: 5px 12px;
    background: var(--sunken);
    color: var(--muted);
    font-size: 12px;
    border-radius: 7px 7px 0 0;
    margin-bottom: 4px;
}
.diff .fn.none { padding: 0; margin: 0; }
.diff .l { padding: 0 12px; display: flex; }
.diff .l .code { flex: none; white-space: pre; }
.diff .add { background: #e6f1e1; color: #24501a; }
.diff .del { background: #f7e4df; color: #7d2c1c; }

.opts { display: flex; flex-direction: column; gap: 8px; }
.opt { display: flex; gap: 12px; padding: 10px 14px; border: 1px solid var(--line); border-radius: 9px; }
.opt.rec { border: 1.5px solid var(--accent); background: var(--accent-wash); }
.opt .letter {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    background: var(--sunken);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 600;
    font-size: 12.5px;
}
.opt.rec .letter { background: var(--accent); color: #fff; }
.opt .body { flex: 1; display: flex; flex-direction: column; }
.opt .t { font-size: 15px; font-weight: 600; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.opt .tag {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent-text);
    background: var(--accent-soft);
    padding: 1px 6px;
    border-radius: 4px;
}
.opt .note { font-size: 13.5px; color: var(--muted); line-height: 1.4; }

.aff { display: flex; flex-direction: column; gap: 10px; }
.aff .row { display: flex; gap: 14px; align-items: center; }
.aff .row .label { width: 120px; flex: none; font-size: 10.5px; }
.aff .chips { flex: 1; display: flex; gap: 6px; flex-wrap: wrap; }

.unk { display: flex; flex-direction: column; gap: 8px; }
.unk .u { display: flex; gap: 10px; font-size: 15px; line-height: 1.4; }
.unk .q {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    border: 1.5px solid var(--accent);
    color: var(--accent);
    font-size: 11.5px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
}

.ph { display: flex; position: relative; }
.ph .rail { position: absolute; left: 8px; top: 7px; height: 2px; background: var(--line-strong); }
.ph .phase { flex: 1 1 0; position: relative; padding-right: 12px; display: flex; flex-direction: column; }
.ph .dot { width: 16px; height: 16px; border-radius: 50%; background: var(--surface); border: 2px solid var(--ink-2); }
.ph .phase.first .dot { background: var(--accent); border-color: var(--accent); }
.ph .t { margin-top: 9px; font-size: 15px; font-weight: 600; }
.ph .size { font-size: 13px; color: var(--muted); line-height: 1.35; }
`;

/** Each layout's own rules, from its mockup page. */
const LAYOUT_CSS: Record<Layout, string> = {
    brief: `
.brief { padding: 44px 56px 0; display: flex; flex-direction: column; }
.brief .top { justify-content: space-between; }
.brief .title { margin-top: 20px; max-width: 820px; }
.brief .pitch { margin-top: 12px; max-width: 790px; }
.brief .evidence { margin-top: 18px; }
.block { display: flex; flex-direction: column; }
.brief .block { margin-top: 28px; }
.assess {
    margin-top: 30px;
    display: flex;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--paper);
}
.assess .cell { flex: 1 1 0; display: flex; flex-direction: column; padding: 14px 18px 15px; border-left: 1px solid var(--line); }
.assess .cell.first { border-left: 0; }
.assess .row { margin-top: 8px; display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 15px; }
.assess .note { margin-top: 3px; font-size: 13px; color: var(--muted); line-height: 1.4; }
.ask {
    margin: 30px -56px 0;
    padding: 24px 56px 26px;
    background: var(--accent-wash);
    border-top: 1px solid var(--accent-soft);
    display: flex;
    gap: 40px;
}
.ask .decide { flex: 1.15 1 0; display: flex; flex-direction: column; }
.ask .answers { flex: 1 1 0; display: flex; flex-direction: column; }
.ask .label { color: var(--accent-text); }
.ask .do {
    margin-top: 8px;
    font-family: var(--font-display);
    font-size: 23px;
    line-height: 1.25;
    font-weight: 500;
    color: var(--accent-text);
}
.ask .unk { margin-top: 10px; gap: 5px; }
.ask .unk .u { font-size: 14.5px; color: var(--ink-2); }
.ask .unk .q { border: 0; width: 12px; justify-content: flex-start; font-size: 14.5px; color: var(--accent); }
.brief .foot { margin: 0 -56px; padding: 16px 56px; border-top: 1px solid var(--line); }
`,
    beforeAfter: `
.ba { padding: 34px 48px 0; display: flex; flex-direction: column; }
.ba .top { justify-content: space-between; }
.ba .title { margin-top: 14px; font-size: 31px; }
.ba .pitch { margin-top: 6px; font-size: 16px; }
.ba .evidence { margin-top: 14px; }
.ba .evidence .n { font-size: 28px; }
.ba .block { margin-top: 22px; }
.bottom { margin-top: 22px; display: flex; align-items: center; gap: 22px; }
.m { flex: none; display: flex; flex-direction: column; gap: 5px; }
.m .v { display: flex; gap: 8px; align-items: center; font-size: 14px; font-weight: 600; }
.m .label { font-size: 10.5px; }
.ba .yes { width: 16px; height: 16px; }
.ask {
    margin-left: auto;
    flex: 0 1 auto;
    max-width: 420px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 16px 10px 14px;
    background: var(--ink);
    color: var(--surface);
    border-radius: 10px;
    font-size: 14.5px;
    line-height: 1.35;
}
.ask .label { color: #bdb7aa; font-size: 10.5px; flex: none; }
.ba .foot { margin: 22px -48px 0; padding: 12px 48px; border-top: 1px solid var(--line); }
`,
    scorecard: `
.sc { display: flex; align-items: stretch; }
.main { flex: 1; min-width: 0; padding: 36px 40px 0 48px; display: flex; flex-direction: column; }
.sc .title { margin-top: 16px; font-size: 34px; }
.sc .pitch { margin-top: 10px; font-size: 16.5px; }
.sc .block { margin-top: 22px; }
.sc .blocks { display: flex; flex-direction: column; padding-bottom: 26px; }
.main .foot { margin: auto -40px 0 -48px; padding: 13px 40px 13px 48px; border-top: 1px solid var(--line); }
.sc .stat .v { font-size: 30px; }
.sc .stat { padding: 14px 8px 14px 16px; }
.sc .stat .l { font-size: 12.5px; }
.sc .points .pt { font-size: 14.5px; }
.sc .cols { gap: 22px; }
.sc .diff { font-size: 11.5px; }
.sc .flow .n { font-size: 13px; padding: 8px 9px; }
.sc .aff .row .label { width: 90px; }
.side {
    width: 340px;
    flex: none;
    background: var(--ink);
    color: #eeeae2;
    padding: 34px 30px 26px;
    display: flex;
    flex-direction: column;
}
.side .q { font-family: var(--font-display); font-size: 25px; line-height: 1.15; font-weight: 500; }
.side .label { color: #a49e92; font-size: 10.5px; }
.score { margin-top: 20px; display: flex; flex-direction: column; gap: 13px; }
.score .r { display: flex; gap: 14px; }
.score .k { width: 74px; flex: none; padding-top: 2px; }
.score .v { flex: 1; display: flex; flex-direction: column; gap: 2px; }
.score .lv { display: flex; align-items: center; gap: 9px; font-weight: 600; font-size: 14.5px; line-height: 1.2; }
.score .note { font-size: 12.5px; color: #a49e92; line-height: 1.35; }
.side .pips .pip { background: rgba(255, 255, 255, 0.16); width: 14px; height: 6px; }
.side .pips.impact .pip.on { background: #7ea8d8; }
.side .pips.effort .pip.on { background: #cbc5b9; }
.side .pips.risk .pip.on { background: #e0a56f; }
.side .yes { width: 16px; height: 16px; }
.side .evidence { margin-top: 20px; padding-top: 16px; border-top: 1px solid rgba(255, 255, 255, 0.14); }
.side .evidence .n { font-size: 44px; color: #e0a56f; }
.side .evidence .t { font-size: 13.5px; color: #cbc5b9; }
.next { display: flex; flex-direction: column; margin-top: auto; background: #fffefb; color: var(--ink); border-radius: 10px; padding: 12px 14px 13px; }
.side .next { margin-top: 22px; }
.next .label { color: var(--accent-text); }
.next .p { margin-top: 4px; font-size: 14.5px; line-height: 1.35; font-weight: 500; }
`,
    banner: `
.bn { padding: 26px 40px 0 46px; display: flex; flex-direction: column; }
.bn .top .brand { margin-left: auto; display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--muted); }
.bn .top .brand svg { width: 16px; height: 16px; }
.bn .title { margin-top: 12px; font-size: 29px; }
.bn .pitch { margin-top: 6px; font-size: 15.5px; }
.bn .evidence { margin-top: 10px; }
.bn .evidence .n { font-size: 24px; }
.bn .evidence .t { font-size: 13.5px; }
.strip {
    margin: 18px -40px 0 -46px;
    padding: 14px 40px 15px 46px;
    background: var(--paper);
    border-top: 1px solid var(--line);
    display: flex;
    align-items: center;
    gap: 22px;
}
.m { flex: none; display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 600; }
.m .label { font-size: 10.5px; margin-right: 2px; }
.bn .pips .pip { width: 13px; height: 6px; }
.bn .yes { width: 16px; height: 16px; }
.ask {
    margin-left: auto;
    flex: 0 1 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 14px;
    padding-left: 22px;
    border-left: 1px solid var(--line-strong);
}
.ask .label { color: var(--accent-text); font-size: 10.5px; flex: none; }
.ask .do { color: var(--accent-text); font-weight: 600; }
`
};

/** The whole stylesheet for one layout: the frame, the card blocks, then the layout's own rules. */
export function cardCss(layout: Layout): string {
    return `${FRAME_CSS}\n${BLOCKS_CSS}\n${LAYOUT_CSS[layout]}`;
}
