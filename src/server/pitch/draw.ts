import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import satori, { type Font, type SatoriNode } from 'satori';
import type { CardPart, PitchCard } from '../../shared/pitch.js';
import { type CardMeta, partLabel } from './frame.js';
import { LAYOUT_DRAWINGS } from './layouts/index.js';

/** The card's width in CSS pixels. The PNG is drawn at 2x, so 1920 pixels wide. */
export const CARD_WIDTH = 960;

/** The PNG's width: the card at 2x, so it stays sharp when a ticket shrinks it. */
export const PNG_WIDTH = CARD_WIDTH * 2;

/** Where the drawing engine's files are: the resvg `.wasm` and the folder holding the bundled fonts. */
export interface CardAssets {
    wasmFile: string;
    fontsDir: string;
}

export { type Box, type CardPart, partAt } from '../../shared/pitch.js';

/** A drawn card: the PNG, the SVG it was painted from, its size in CSS pixels and its parts. */
export interface DrawnCard {
    png: Uint8Array;
    svg: string;
    width: number;
    height: number;
    parts: CardPart[];
}

/** The bundled fonts: every family in weights 400 to 600, as `assets/fonts/<file>-<weight>.woff`. */
const FONT_FILES: { name: string; file: string }[] = [
    { name: 'IBM Plex Sans', file: 'ibm-plex-sans' },
    { name: 'Newsreader', file: 'newsreader' },
    { name: 'IBM Plex Mono', file: 'ibm-plex-mono' }
];
const FONT_WEIGHTS = [400, 500, 600] as const;

let wasmReady: Promise<void> | undefined;

/**
 * Start resvg's WebAssembly once per process: resvg refuses a second start. A failed start is forgotten, so the next
 * card tries again.
 */
function startWasm(wasmFile: string): Promise<void> {
    wasmReady ??= readFile(wasmFile)
        .then((bytes) => initWasm(bytes))
        .catch((error: unknown) => {
            wasmReady = undefined;
            throw error;
        });
    return wasmReady;
}

/**
 * Draws pitch cards with no browser and no network: Satori lays a layout out as an SVG with its text as shapes, and
 * resvg paints the SVG into a PNG at 2x. Every card uses only the bundled fonts, in the light theme, so two machines
 * draw the same card. The page's preview and the exported PNG both come from `draw`.
 */
export class CardDrawer {
    private constructor(private readonly fonts: Font[]) {}

    /** Load the bundled fonts and start resvg. */
    static async load(assets: CardAssets): Promise<CardDrawer> {
        const [fonts] = await Promise.all([
            Promise.all(
                FONT_FILES.flatMap(({ name, file }) =>
                    FONT_WEIGHTS.map(async (weight) => ({
                        name,
                        data: await readFile(join(assets.fontsDir, `${file}-${weight}.woff`)),
                        weight,
                        style: 'normal' as const
                    }))
                )
            ),
            startWasm(assets.wasmFile)
        ]);
        return new CardDrawer(fonts);
    }

    /**
     * Lay a card out in its own layout without painting it: the SVG, its height in CSS pixels, and every element's box
     * from that one layout pass.
     */
    async layout(card: PitchCard, meta: CardMeta): Promise<{ svg: string; height: number; nodes: SatoriNode[] }> {
        const nodes: SatoriNode[] = [];
        const Layout = LAYOUT_DRAWINGS[card.layout];
        const svg = await satori(Layout({ card, meta }), {
            width: CARD_WIDTH,
            fonts: this.fonts,
            pointScaleFactor: 2,
            onNodeDetected: (node) => nodes.push(node)
        });
        return { svg, height: svgHeight(svg), nodes };
    }

    /** Draw a card in its own layout: the PNG, 1920 pixels wide, and where each part of it is. */
    async draw(card: PitchCard, meta: CardMeta): Promise<DrawnCard> {
        const { svg, height, nodes } = await this.layout(card, meta);
        const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: PNG_WIDTH }, background: '#fffefb' });
        try {
            const image = resvg.render();
            try {
                return { png: image.asPng(), svg, width: CARD_WIDTH, height, parts: partsOf(nodes, card, height) };
            } finally {
                image.free();
            }
        } finally {
            resvg.free();
        }
    }
}

/** The height Satori gave the SVG, which grows with the card's text. */
function svgHeight(svg: string): number {
    const match = /^<svg[^>]*\sheight="([\d.]+)"/.exec(svg);
    if (!match) throw new Error('Satori drew an SVG with no height');
    return Number(match[1]);
}

/** The card's marked parts and their boxes, from the same layout pass that drew the card. */
function partsOf(nodes: readonly SatoriNode[], card: PitchCard, height: number): CardPart[] {
    return nodes.flatMap((node) => {
        const id: unknown = node.props['data-part'];
        if (typeof id !== 'string') return [];
        const box = {
            x: node.left / CARD_WIDTH,
            y: node.top / height,
            width: node.width / CARD_WIDTH,
            height: node.height / height
        };
        return [{ id, label: partLabel(id, card), box }];
    });
}
