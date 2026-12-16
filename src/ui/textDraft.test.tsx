import { beforeEach, describe, expect, it } from 'vitest';
import { confirmDiscard, loadTextDraft, saveTextDraft, textDraftKey } from './textDraft';

describe('text drafts', () => {
    beforeEach(() => window.localStorage.clear());

    it('stores a draft per page and key, and forgets a blank one', () => {
        saveTextDraft('add-x', 'reply:T-1', 'half a thought');
        expect(loadTextDraft('add-x', 'reply:T-1')).toBe('half a thought');
        expect(loadTextDraft('add-y', 'reply:T-1')).toBeUndefined();
        saveTextDraft('add-x', 'reply:T-1', '   ');
        expect(window.localStorage.getItem(textDraftKey('add-x', 'reply:T-1'))).toBeNull();
    });

    it('asks before discarding typed text, and not for an empty box', () => {
        const asked: string[] = [];
        const answer = (value: boolean) => (message: string) => {
            asked.push(message);
            return value;
        };
        expect(confirmDiscard('', answer(false))).toBe(true);
        expect(confirmDiscard('  ', answer(false))).toBe(true);
        expect(asked).toHaveLength(0);
        expect(confirmDiscard('typed', answer(false))).toBe(false);
        expect(confirmDiscard('typed', answer(true))).toBe(true);
        expect(asked).toHaveLength(2);
    });

});
