import { diffWordsWithSpace } from 'diff';
import type { Token } from './highlight';

/** A stretch of a line's text, from `start` up to but not including `end`, in characters. */
export type Span = readonly [start: number, end: number];

/** The scope a changed word carries, which renders as a `word-change` span inside its line. */
export const WORD_CHANGE = 'word-change';

/** The least share of a line pair that must stay the same for word marks to help rather than mark the whole line. */
const MIN_SAME = 0.4;

/**
 * The words that changed between a removed line and the line that replaced it: the spans of `before` that went and the
 * spans of `after` that came. Undefined when the two lines share too little for word marks to say more than the line's
 * own colour does.
 */
export function wordChanges(before: string, after: string): { removed: Span[]; added: Span[] } | undefined {
    const removed: Span[] = [];
    const added: Span[] = [];
    let [old, next, same] = [0, 0, 0];
    for (const part of diffWordsWithSpace(before, after)) {
        const length = part.value.length;
        if (part.removed) removed.push([old, (old += length)]);
        else if (part.added) added.push([next, (next += length)]);
        else {
            [old, next] = [old + length, next + length];
            same += length;
        }
    }
    if (!removed.length && !added.length) return undefined;
    if (same < MIN_SAME * Math.max(before.length, after.length)) return undefined;
    return { removed, added };
}

/** A row of a diff as word marks need it: its kind and text. */
interface DiffLine {
    kind: string;
    text: string;
}

/**
 * The changed words of each row of a diff, by row index: in each change, a run of removed lines then a run of added
 * ones, the first removed line pairs with the first added line, the second with the second, and so on. Rows with no
 * pair, or a pair too unlike for word marks, have none.
 */
export function diffWordSpans(rows: readonly DiffLine[]): (Span[] | undefined)[] {
    const spans: (Span[] | undefined)[] = rows.map(() => undefined);
    let at = 0;
    while (at < rows.length) {
        if (rows[at]?.kind !== 'remove') {
            at += 1;
            continue;
        }
        const removed: number[] = [];
        while (rows[at]?.kind === 'remove') removed.push(at++);
        const added: number[] = [];
        while (rows[at]?.kind === 'add') added.push(at++);
        for (let pair = 0; pair < Math.min(removed.length, added.length); pair += 1) {
            const [before, after] = [removed[pair]!, added[pair]!];
            const changes = wordChanges(rows[before]!.text, rows[after]!.text);
            if (!changes) continue;
            spans[before] = changes.removed;
            spans[after] = changes.added;
        }
    }
    return spans;
}

/**
 * A line's highlight tokens with the characters in `spans` split out and given the `word-change` scope, outermost, so
 * the changed words show inside their highlighted code.
 */
export function markWords(tokens: readonly Token[], spans: readonly Span[] | undefined): Token[] {
    if (!spans?.length) return [...tokens];
    const marked: Token[] = [];
    let offset = 0;
    for (const token of tokens) {
        const [start, end] = [offset, offset + token.text.length];
        offset = end;
        // Every boundary inside this token, then each piece between two boundaries, marked when a span covers it.
        const cuts = [start, ...spans.flat().filter((cut) => cut > start && cut < end), end].sort((a, b) => a - b);
        for (let index = 0; index < cuts.length - 1; index += 1) {
            const [from, to] = [cuts[index]!, cuts[index + 1]!];
            if (from === to) continue;
            const text = token.text.slice(from - start, to - start);
            const changed = spans.some(([spanStart, spanEnd]) => from >= spanStart && to <= spanEnd);
            marked.push(changed ? { text, scopes: [WORD_CHANGE, ...token.scopes] } : { text, scopes: token.scopes });
        }
    }
    return marked;
}
