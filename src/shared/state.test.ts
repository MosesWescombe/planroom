import { describe, expect, it } from 'vitest';
import { pitchCard } from './pitch.js';
import { exampleCard } from './pitchCatalog.js';
import { emptyState, parseStateFile, recordsDir, StateFileError } from './state.js';

describe('persisted state', () => {
    it('round-trips a fresh session', () => {
        const state = emptyState('add-x', 'Add X', '2026-09-29T00:00:00.000Z');
        expect(parseStateFile(JSON.stringify(state), 'state.json')).toEqual(state);
    });

    it('reads a file saved before plans had a format as an OpenSpec plan', () => {
        const { format: _format, ...saved } = emptyState('add-x', 'Add X', 'now', 'markdown');
        expect(parseStateFile(JSON.stringify(saved), 'state.json').format).toBe('openspec');
    });

    it.each(['plan', 'ask'] as const)('reads a %s saved before reviews existed, with its records intact', (kind) => {
        const {
            review: _review,
            slides: _slides,
            items: _items,
            reactions: _reactions,
            takes: _takes,
            notes: _notes,
            ...state
        } = {
            ...emptyState('add-x', 'Add X', 'now'),
            kind
        };
        const saved = { ...state, counters: { thread: 2, message: 1, suggestion: 0 } };
        const loaded = parseStateFile(JSON.stringify(saved), 'state.json');
        expect(loaded).toMatchObject({ ...saved, counters: { thread: 2, message: 1, suggestion: 0, note: 0 } });
        expect(loaded).toMatchObject({ review: null, slides: {}, items: {}, reactions: {}, takes: {}, notes: {} });
    });

    it('rejects an old schema version with a message that says what to do', () => {
        const old = { ...emptyState('add-x', 'Add X', 'now'), schemaVersion: 0 };
        expect(() => parseStateFile(JSON.stringify(old), 'state.json')).toThrow(StateFileError);
        expect(() => parseStateFile(JSON.stringify(old), 'state.json')).toThrow(
            /schemaVersion 0, but this Planroom reads version 1\. Update Planroom/
        );
    });

    it('rejects a torn or mismatched file by name', () => {
        expect(() => parseStateFile('{"schemaVer', 'state.json')).toThrow(/state.json is not valid JSON/);
        expect(() => parseStateFile(JSON.stringify({ schemaVersion: 1, changeId: 3 }), 'state.json')).toThrow(
            /does not match the state schema at changeId/
        );
    });

    it('keeps a pitch and its card, in its own records folder', () => {
        const state = {
            ...emptyState('split-app-css', 'Split app.css', 'now'),
            kind: 'pitch' as const,
            pitch: { card: pitchCard.parse(exampleCard), version: 1, from: { kind: 'plan' as const, id: 'add-css-modules' } }
        };
        const loaded = parseStateFile(JSON.stringify(state), 'state.json');
        expect(loaded).toEqual(state);
        expect(recordsDir(loaded)).toBe('.planroom/pitches/split-app-css');
    });

    it.each(['plan', 'ask', 'review'] as const)('reads a %s saved before pitches existed, unchanged', (kind) => {
        const { pitch: _pitch, ...saved } = { ...emptyState('add-x', 'Add X', 'now'), kind };
        const loaded = parseStateFile(JSON.stringify(saved), 'state.json');
        expect(loaded).toEqual({ ...saved, pitch: null });
    });

    it('refuses a saved pitch whose card breaks a limit, naming the field', () => {
        const card = { ...pitchCard.parse(exampleCard), title: 'x'.repeat(71) };
        const state = { ...emptyState('p', 'P', 'now'), kind: 'pitch', pitch: { card, version: 1 } };
        expect(() => parseStateFile(JSON.stringify(state), 'state.json')).toThrow(/at pitch\.card\.title/);
    });
});
