import { describe, expect, it } from 'vitest';
import type { GroupProgress } from '../../shared/derive';
import { railSections } from './railSections';

/** A group at `path`, with its heading and name as `groupProgress` derives them. */
function group(path: string): GroupProgress {
    const [first = path, ...rest] = path.split('/');
    return { path, heading: first.toUpperCase(), name: rest.join(' / ') || first, resolved: 0, total: 1, questionIds: [] };
}

/** The sections as heading and group paths, to compare at a glance. */
function shape(paths: string[]) {
    return railSections(paths.map(group)).map((section) => [section.heading, section.groups.map((each) => each.path)]);
}

describe('railSections', () => {
    it('keeps groups with subgroups under their shared heading', () => {
        expect(shape(['scope/limits', 'scope/users', 'deep-dive/failure'])).toEqual([
            ['SCOPE', ['scope/limits', 'scope/users']],
            ['DEEP-DIVE', ['deep-dive/failure']]
        ]);
    });

    it('lists back-to-back groups with no subgroup together, with no heading', () => {
        expect(shape(['read-first', 'setup', 'scope/limits', 'tasks', 'pull'])).toEqual([
            [undefined, ['read-first', 'setup']],
            ['SCOPE', ['scope/limits']],
            [undefined, ['tasks', 'pull']]
        ]);
    });
});
