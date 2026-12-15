import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '../../shared/view';
import { foldRuns, runTitle, stemOf } from './activityRuns';

let id = 0;
const entry = (title: string, kind?: ActivityEntry['kind']): ActivityEntry => ({
    id: ++id,
    at: '2026-12-15T00:00:00.000Z',
    title,
    ...(kind ? { kind } : {})
});

describe('activity runs', () => {
    it('splits a title into its shared words and the id at its end', () => {
        expect(stemOf('You agreed with f21')).toEqual({ stem: 'You agreed with', name: 'f21' });
        expect(stemOf('Reworded Q-13')).toEqual({ stem: 'Reworded', name: 'Q-13' });
        expect(stemOf('You dropped a comment')).toEqual({ stem: 'You dropped a comment' });
    });

    it('folds three or more of your own actions in a row that share their words, and leaves the rest', () => {
        const feed = [
            entry('Posted 4 comments'),
            ...['f21', 'f20', 'f15', 'f11'].map((name) => entry(`You agreed with ${name}`, 'yours')),
            entry('You rejected f4', 'yours'),
            entry('You dropped a comment', 'yours'),
            entry('You dropped a comment', 'yours')
        ];
        const folded = foldRuns(feed);
        expect(folded).toHaveLength(5);
        expect(folded[1]).toMatchObject({ stem: 'You agreed with', names: ['f21', 'f20', 'f15', 'f11'] });
        expect(folded.slice(2).map((item) => ('title' in item ? item.title : 'run'))).toEqual([
            'You rejected f4',
            'You dropped a comment',
            'You dropped a comment'
        ]);
    });

    it('does not fold the agent’s changes, however alike', () => {
        const feed = ['f1', 'f2', 'f3'].map((name) => entry(`Updated ${name}`));
        expect(foldRuns(feed)).toEqual(feed);
    });

    it('names the first few of a run and counts the rest, or counts a run of the same words', () => {
        const agreed = foldRuns(['f9', 'f8', 'f7', 'f6', 'f5'].map((name) => entry(`You agreed with ${name}`, 'yours')))[0];
        const dropped = foldRuns([1, 2, 3].map(() => entry('You dropped a comment', 'yours')))[0];
        expect(agreed && 'stem' in agreed && runTitle(agreed)).toBe('You agreed with f9, f8, f7 and 2 more');
        expect(dropped && 'stem' in dropped && runTitle(dropped)).toBe('You dropped a comment, 3 times');
    });
});
