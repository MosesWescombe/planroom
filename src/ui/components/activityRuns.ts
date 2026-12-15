import type { ActivityEntry } from '../../shared/view';

/** A run of your own actions that differ only in what they name, shown as one line that opens to each. */
export interface ActivityRun {
    /** The words they share, e.g. "You agreed with". */
    stem: string;
    /** What each names, newest first, e.g. f21, f20; empty when the entries are the same words. */
    names: string[];
    entries: ActivityEntry[];
}

/** The shortest run that folds into one line: two of a kind still read fine apart. */
const RUN_MIN = 3;

/** A record's id at the end of an entry's title (f21, Q-13, I-3): a word that holds a digit. */
const TRAILING_NAME = /^(.*\S)\s+(\S*\d\S*)$/;

/** An entry's title split into the words a run shares and the name at its end, if it ends in one. */
export function stemOf(title: string): { stem: string; name?: string } {
    const match = TRAILING_NAME.exec(title);
    return match ? { stem: match[1]!, name: match[2]! } : { stem: title };
}

/**
 * The feed with each run of `RUN_MIN` or more of your own actions in a row that share their words, such as nine "You
 * agreed with f…" in a row, folded into one run. Every other entry stays as it is, in order.
 */
export function foldRuns(entries: readonly ActivityEntry[]): (ActivityEntry | ActivityRun)[] {
    const out: (ActivityEntry | ActivityRun)[] = [];
    let index = 0;
    while (index < entries.length) {
        const first = entries[index]!;
        if (first.kind !== 'yours') {
            out.push(first);
            index += 1;
            continue;
        }
        const { stem } = stemOf(first.title);
        let end = index + 1;
        while (end < entries.length && entries[end]!.kind === 'yours' && stemOf(entries[end]!.title).stem === stem) end += 1;
        const run = entries.slice(index, end);
        if (run.length >= RUN_MIN)
            out.push({ stem, names: run.flatMap((entry) => stemOf(entry.title).name ?? []), entries: run });
        else out.push(...run);
        index = end;
    }
    return out;
}

/** How many names a run's line lists before it says how many more. */
const NAMES_SHOWN = 3;

/** A run's one line: "You agreed with f21, f20, f15 and 6 more", or "You dropped a comment, 4 times". */
export function runTitle(run: ActivityRun): string {
    if (run.names.length === 0) return `${run.stem}, ${run.entries.length} times`;
    const shown = run.names.slice(0, NAMES_SHOWN).join(', ');
    const more = run.names.length - NAMES_SHOWN;
    return more > 0 ? `${run.stem} ${shown} and ${more} more` : `${run.stem} ${shown}`;
}
