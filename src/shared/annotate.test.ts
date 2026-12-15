import { describe, expect, it } from 'vitest';
import {
    type AnnotateParts,
    type AnnotateRecord,
    type AnnotationRecord,
    annotateComments,
    annotateMarkdown,
    annotationContent,
    countByKind,
    diffEndsOf,
    postableComments,
    sideList,
    suggestions,
    uncommentedFiles
} from './annotate.js';
import { emptyState, parseStateFile } from './state.js';

const AT = '2026-12-15T00:00:00.000Z';

/** An annotation of PR 412 on Bitbucket, one snapshot of three changed files. */
function annotate(overrides: Partial<AnnotateRecord> = {}): AnnotateRecord {
    return {
        target: { kind: 'pr', host: 'bitbucket', workspace: 'acme', repo: 'api', number: 412 },
        title: 'Cap retries',
        description: '',
        density: 'normal',
        snapshots: [
            {
                n: 1,
                commit: 'c1',
                base: 'b1',
                files: [
                    { path: 'src/retry.ts', status: 'modified', additions: 3, deletions: 1 },
                    { path: 'src/policy.ts', status: 'added', additions: 1, deletions: 0 },
                    { path: 'src/api.ts', status: 'modified', additions: 1, deletions: 1 }
                ],
                reason: 'the annotation started',
                at: AT
            }
        ],
        posts: {},
        ...overrides
    };
}

/** One of the agent's annotations on `src/retry.ts`. */
function annotation(
    id: string,
    kind: AnnotationRecord['kind'],
    start: number,
    extra: Partial<AnnotationRecord> = {}
): AnnotationRecord {
    return {
        id,
        kind,
        anchor: { file: 'src/retry.ts', side: 'new', start },
        text: `Why ${id}.`,
        version: 1,
        snapshot: 1,
        createdAt: AT,
        updatedAt: AT,
        ...extra
    };
}

function parts(overrides: Partial<AnnotateParts> = {}): AnnotateParts {
    return { annotate: annotate(), annotations: {}, annotationMarks: {}, notes: {}, ...overrides };
}

describe('annotation records', () => {
    it('loads a session saved before annotate existed unchanged, with no annotation', () => {
        const {
            annotate: _annotate,
            annotations: _annotations,
            annotationMarks: _marks,
            ...old
        } = emptyState('add-x', 'Add x', AT);
        const state = parseStateFile(JSON.stringify(old), 'state.json');
        expect(state).toMatchObject({ kind: 'plan', annotate: null, annotations: {}, annotationMarks: {} });
    });

    it('needs lines for a comment, and takes a suggestion on a whole file', () => {
        const base = { id: 'a1', anchor: { file: 'src/retry.ts' }, text: 'Why.' };
        expect(annotationContent.safeParse({ ...base, kind: 'why' }).success).toBe(false);
        expect(annotationContent.safeParse({ ...base, kind: 'suggestion' }).success).toBe(true);
        expect(annotationContent.safeParse({ ...base, kind: 'why', text: 'x'.repeat(601) }).success).toBe(false);
    });
});

describe('the comments an annotation posts', () => {
    it('tags moved and out-of-scope comments, signs none, and leaves dropped ones and suggestions out of Post', () => {
        const state = parts({
            annotations: {
                a1: annotation('a1', 'outOfScope', 4),
                a2: annotation('a2', 'moved', 2),
                a3: annotation('a3', 'why', 3),
                s1: annotation('s1', 'suggestion', 5),
                w1: annotation('w1', 'why', 6, { withdrawn: 'no longer needed' })
            },
            annotationMarks: { a3: { dropped: true, version: 1, at: AT } }
        });
        expect(annotateComments(state).map((comment) => [comment.key, comment.body, comment.dropped])).toEqual([
            ['annotation:a2', '**Moved:** Why a2.', false],
            ['annotation:a3', 'Why a3.', true],
            ['annotation:a1', '**Out of scope:** Why a1.', false]
        ]);
        expect(postableComments(state).map((comment) => comment.key)).toEqual(['annotation:a2', 'annotation:a1']);
        expect(suggestions(state).map((record) => record.id)).toEqual(['s1']);
    });

    it("posts a reword in place of the agent's words, and offers a newer draft beside it", () => {
        const state = parts({
            annotations: { a1: annotation('a1', 'why', 2, { text: 'A newer draft.', version: 3 }) },
            annotationMarks: { a1: { text: 'My words.', version: 2, at: AT } }
        });
        expect(annotateComments(state)[0]).toMatchObject({ body: 'My words.', reworded: true, offered: 'A newer draft.' });
    });

    it("posts the author's own comment as written, with no tag", () => {
        const state = parts({
            notes: {
                'N-1': { id: 'N-1', round: 1, anchor: { file: 'src/api.ts', side: 'new', start: 1 }, text: 'Keep this.', at: AT }
            }
        });
        expect(postableComments(state)).toEqual([expect.objectContaining({ key: 'note:N-1', body: 'Keep this.' })]);
    });

    it('lists out of scope first, then moved, why and the author’s own, with dropped ones last, and counts them', () => {
        const state = parts({
            annotations: {
                a1: annotation('a1', 'why', 1),
                a2: annotation('a2', 'outOfScope', 9),
                a3: annotation('a3', 'moved', 5),
                a4: annotation('a4', 'outOfScope', 2)
            },
            annotationMarks: { a2: { dropped: true, version: 1, at: AT } }
        });
        const list = sideList(annotateComments(state));
        expect(list.map((comment) => comment.annotationId)).toEqual(['a4', 'a3', 'a1', 'a2']);
        expect(countByKind(list)).toEqual({ outOfScope: 1, moved: 1, why: 1, note: 0, dropped: 1 });
    });

    it('lists the changed files with no comment or suggestion by name', () => {
        const state = parts({
            annotations: {
                a1: annotation('a1', 'why', 2),
                s1: { ...annotation('s1', 'suggestion', 1), anchor: { file: 'src/api.ts', side: 'new' } }
            }
        });
        expect(uncommentedFiles(state).map((file) => file.path)).toEqual(['src/policy.ts']);
    });

    it('copies the kept comments as Markdown, each under its file and lines', () => {
        const state = parts({
            annotations: { a1: annotation('a1', 'outOfScope', 4), a2: annotation('a2', 'why', 2) },
            annotationMarks: { a2: { dropped: true, version: 1, at: AT } }
        });
        expect(annotateMarkdown('Cap retries', annotateComments(state))).toBe(
            '# Comments on Cap retries\n\n### `src/retry.ts:4`\n\n**Out of scope:** Why a1.\n'
        );
    });
});

describe('the diff the page reads', () => {
    it("reads an annotation's snapshot by number, or the last one", () => {
        const second = { n: 2, commit: 'c2', base: 'b1', files: [], reason: 'rework', at: AT };
        const state = { review: null, annotate: annotate({ snapshots: [...annotate().snapshots, second] }) };
        expect(diffEndsOf(state, undefined)).toEqual({ n: 2, base: 'b1', head: 'c2', files: [] });
        expect(diffEndsOf(state, 1)).toMatchObject({ n: 1, head: 'c1' });
        expect(diffEndsOf(state, 3)).toBeUndefined();
        expect(diffEndsOf({ review: null, annotate: null }, undefined)).toBeUndefined();
    });
});
