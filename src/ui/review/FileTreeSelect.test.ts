import { describe, expect, it } from 'vitest';
import { placePopup } from './FileTreeSelect';

describe('FileTreeSelect', () => {
    it('opens the popup under its button, fixed to the window, as tall as the room under it allows', () => {
        expect(placePopup({ top: 100, bottom: 130, left: 40 }, 800)).toEqual({ top: 134, left: 40, maxHeight: 320 });
        expect(placePopup({ top: 500, bottom: 530, left: 40 }, 720)).toEqual({ top: 534, left: 40, maxHeight: 182 });
    });

    it('opens the popup above its button when the room under it is short and there is more above', () => {
        expect(placePopup({ top: 600, bottom: 630, left: 40 }, 700)).toEqual({ bottom: 104, left: 40, maxHeight: 320 });
        expect(placePopup({ top: 100, bottom: 130, left: 40 }, 200)).toEqual({ bottom: 104, left: 40, maxHeight: 92 });
        // Short on both sides, it takes whichever side has more room: here, under.
        expect(placePopup({ top: 60, bottom: 90, left: 40 }, 200)).toEqual({ top: 94, left: 40, maxHeight: 102 });
    });
});
