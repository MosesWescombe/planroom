import { mkdirSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { LAYOUTS } from '../../shared/pitch.js';
import { mockupCard, pngWidth, testAssets } from '../../test/pitchCards.js';
import { CardDrawer, partAt } from './draw.js';

const meta = { id: 'split-app-css', date: '2026-12-14' };
let drawer: CardDrawer;

beforeAll(async () => {
    drawer = await CardDrawer.load(testAssets);
});

describe('drawing a card', () => {
    it.each(LAYOUTS)('draws the %s mockup card to a PNG 1920 pixels wide', async (layout) => {
        const drawn = await drawer.draw(mockupCard(layout), meta);
        expect(pngWidth(drawn.png)).toBe(1920);
        expect(drawn.width).toBe(960);
        // Set PITCH_CARD_OUT to a folder to look at the drawn cards.
        const out = process.env.PITCH_CARD_OUT;
        if (out) {
            mkdirSync(out, { recursive: true });
            writeFileSync(`${out}/${layout}.png`, drawn.png);
        }
    });

    it('loads a second time in one process, as resvg starts only once', async () => {
        const again = await CardDrawer.load(testAssets);
        expect(pngWidth((await again.draw(mockupCard('banner'), meta)).png)).toBe(1920);
    });
});

describe('naming the part under a point', () => {
    it('names the ask under a point on the ask, and nothing on the margin', async () => {
        const { parts } = await drawer.draw(mockupCard('brief'), meta);
        const ask = parts.find((candidate) => candidate.id === 'ask');
        expect(ask).toBeDefined();
        const centre = ask ? { x: ask.box.x + ask.box.width / 2, y: ask.box.y + ask.box.height / 2 } : { x: 0, y: 0 };
        expect(partAt(parts, centre)?.label).toBe('the ask');
        expect(partAt(parts, { x: 0.01, y: 0.5 })).toBeUndefined();
    });
});
