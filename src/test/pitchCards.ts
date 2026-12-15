import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { CardAssets } from '../server/pitch/draw.js';
import { type Layout, type PitchCard, type PitchCardInput, pitchCard } from '../shared/pitch.js';
import { exampleCard } from '../shared/pitchCatalog.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

/** The drawing engine's files in a checkout: resvg's `.wasm` from node_modules and the bundled fonts. */
export const testAssets: CardAssets = {
    wasmFile: createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm'),
    fontsDir: `${repoRoot}assets/fonts`
};

/** The four mockups in `docs/pitch-cards/` as cards, one per layout. */
export const mockupCards: Record<Layout, PitchCardInput> = {
    brief: {
        ...exampleCard,
        blocks: [
            {
                type: 'stats',
                items: [
                    { value: '8,506', label: 'lines in one global stylesheet' },
                    { value: '56', label: 'components share it' },
                    { value: '0', label: 'new dependencies (Vite has CSS modules)' }
                ]
            },
            {
                type: 'beforeAfter',
                before: {
                    label: 'The problem today',
                    points: [
                        'A class rename in one screen can restyle another, and nothing flags it.',
                        'Nobody can tell which of the 1,297 rules are dead, so the file only grows.',
                        'Small UI fixes show up as noisy diffs in a file everyone touches.'
                    ]
                },
                after: {
                    label: "What we'd change",
                    points: [
                        'Give each component a colocated *.module.css file.',
                        'Keep theme tokens and resets global in app.css.',
                        'Move one folder per PR, starting with review/.'
                    ]
                }
            },
            {
                type: 'unknowns',
                items: [
                    'How many rules are shared across folders?',
                    'Do any tests depend on global class names?',
                    'Does the exported HTML still inline every style?'
                ]
            }
        ]
    },
    beforeAfter: {
        kind: 'tooling',
        layout: 'beforeAfter',
        title: 'Deploy the bespoke stack from Jenkins, like app and web',
        pitch: 'One of our stacks still ships by hand. The pipeline we already run for the other two can take it.',
        where: 'scopious-platform · deploys',
        blocks: [
            {
                type: 'beforeAfter',
                before: {
                    label: 'Today · by hand',
                    points: [
                        'SSH to the swarm manager',
                        'Pull the stack file from iot-platform-config',
                        'Run docker stack deploy by hand',
                        'Tell the team in Slack'
                    ],
                    outcome: { value: '~20 min', note: 'No record of who deployed which tag' }
                },
                after: {
                    label: 'Proposed · Jenkins',
                    points: ['Pick bespoke in manualDeploymentPipeline', 'Jenkins deploys the tag pinned in the stack file'],
                    outcome: { value: '~3 min', note: 'Every deploy logged, same as app and web' }
                }
            }
        ],
        assessment: {
            impact: { level: 'medium', note: 'One less manual deploy' },
            effort: { level: 'low', note: 'One stack name in a list' },
            risk: { level: 'low', note: 'Same pipeline as app and web' }
        },
        ask: { type: 'yesno', text: "Add bespoke to the deploy pipeline's stack list?" }
    },
    scorecard: {
        kind: 'feature',
        layout: 'scorecard',
        title: 'Rate limit the public API per key',
        pitch: 'One noisy integration can slow the API for every customer. A per-key limit protects everyone and tells callers when to back off.',
        where: 'public-api · gateway',
        blocks: [
            {
                type: 'flow',
                steps: [{ label: 'Client' }, { label: 'Gateway' }, { label: 'Limiter', new: true }, { label: 'Handler' }],
                note: 'Over-limit calls stop at the limiter with 429 and a Retry-After header.'
            },
            { type: 'affects', groups: [{ label: 'Who it helps', items: ['All API customers', 'On-call', 'Support'] }] }
        ],
        evidence: { value: '3', label: 'incidents this year traced to one caller flooding the API' },
        assessment: {
            impact: { level: 'high', note: 'Stops one caller hurting all' },
            effort: { level: 'medium', note: '3 to 5 days, behind a flag' },
            risk: { level: 'medium', note: 'Tight limits could block big customers' }
        },
        ask: { type: 'spike', text: '2-day spike: run the limiter in shadow mode and log who would hit it.' }
    },
    banner: {
        kind: 'refactor',
        layout: 'banner',
        title: 'Split the 8,500-line app.css into per-component styles',
        pitch: 'One global file holds 1,297 rules for 56 components. Colocated CSS modules make UI changes safer and reviews smaller.',
        where: 'planroom · src/ui',
        blocks: [],
        assessment: {
            impact: { level: 'medium', note: 'Faster, safer UI work' },
            effort: { level: 'medium', note: 'About 6 small PRs' },
            risk: { level: 'low', note: 'One folder at a time' }
        },
        ask: { type: 'spike', text: 'Approve a 1-day spike on the review/ folder' }
    }
};

/** A mockup card, parsed as the server would hold it. */
export function mockupCard(layout: Layout): PitchCard {
    return pitchCard.parse(mockupCards[layout]);
}

/** The width of a PNG, read from its header. */
export function pngWidth(png: Uint8Array): number {
    return Buffer.from(png).readUInt32BE(16);
}
