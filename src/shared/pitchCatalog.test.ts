import { describe, expect, it } from 'vitest';
import { CARD_BLOCK_TYPES, cardBlock, pitchCard } from './pitch.js';
import { exampleCard, pitchCatalog } from './pitchCatalog.js';

describe('the card block catalog', () => {
    it('lists every card block, in the order of the card set', () => {
        expect(Object.keys(pitchCatalog)).toEqual([...CARD_BLOCK_TYPES]);
    });

    it.each(CARD_BLOCK_TYPES)('has a %s example that parses as that card block', (type) => {
        const parsed = cardBlock.parse(pitchCatalog[type].example);
        expect(parsed.type).toBe(type);
    });

    it('shows a whole card that parses', () => {
        expect(pitchCard.safeParse(exampleCard).success).toBe(true);
    });
});
