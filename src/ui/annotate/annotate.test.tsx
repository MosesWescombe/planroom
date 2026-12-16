import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AnnotateRecord, AnnotationMark, AnnotationRecord } from '../../shared/annotate';
import type { ThreadRecord } from '../../shared/records';
import type { NoteRecord } from '../../shared/review';
import type { View } from '../../shared/view';
import { commentThread, NOW } from '../../test/fixtures';
import { editorOf, makeView, posted, storeWith } from '../../test/harness';
import { App } from '../App';
import type { ViewStore } from '../store';

/** The diff of `src/retry.ts` in snapshot 1: the cap goes from 3 to 2 and a log line is added, in one hunk of nine lines. */
const RETRY_PATCH = [
    'diff --git a/src/retry.ts b/src/retry.ts',
    '--- a/src/retry.ts',
    '+++ b/src/retry.ts',
    '@@ -1,8 +1,9 @@',
    ' export function retry() {',
    '-    const limit = 3;',
    '+    const limit = 2;',
    "+    log('retrying');",
    '     return limit;',
    ' }',
    ' ',
    ' export const first = 1;',
    ' export const second = 2;',
    ' export const third = 3;',
    ''
].join('\n');

/** Page events post as usual, and the diff route serves the retry patch for every file. */
function stubDiff(): void {
    const events = fetch;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) =>
            url.startsWith('api/review/diff') ? Response.json({ round: 1, patch: RETRY_PATCH }) : events(url, init)
        )
    );
}

/** An annotation of PR 412 on Bitbucket, one snapshot of three changed files. */
function annotateRecord(overrides: Partial<AnnotateRecord> = {}): AnnotateRecord {
    return {
        target: { kind: 'pr', host: 'bitbucket', workspace: 'acme', repo: 'api', number: 412 },
        title: 'Cap retries',
        description: '',
        link: 'https://bitbucket.org/acme/api/pull-requests/412',
        density: 'normal',
        scope: { ticket: 'PLAT-412', link: 'https://jira.example.com/browse/PLAT-412', bullets: ['Cap the retry policy'] },
        snapshots: [
            {
                n: 1,
                commit: 'c1',
                base: 'b1',
                files: [
                    { path: 'src/retry.ts', status: 'modified', additions: 2, deletions: 1 },
                    { path: 'src/policy.ts', status: 'added', additions: 1, deletions: 0 },
                    { path: 'src/api.ts', status: 'modified', additions: 1, deletions: 1 }
                ],
                reason: 'the annotation started',
                at: NOW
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
        createdAt: NOW,
        updatedAt: NOW,
        ...extra
    };
}

/** An annotation page with its records, rendered as the page renders it. Returns the store, to patch. */
function renderAnnotate(
    parts: {
        annotate?: Partial<AnnotateRecord>;
        annotations?: AnnotationRecord[];
        marks?: Record<string, AnnotationMark>;
        notes?: NoteRecord[];
        threads?: ThreadRecord[];
    } = {},
    extra: Partial<View> = {}
): ViewStore {
    stubDiff();
    const view = makeView(
        {
            threads: parts.threads,
            patch: {
                kind: 'annotate',
                changeId: 'pr-412',
                title: 'Cap retries',
                annotate: annotateRecord(parts.annotate),
                annotations: Object.fromEntries((parts.annotations ?? []).map((record) => [record.id, record])),
                annotationMarks: parts.marks ?? {},
                notes: Object.fromEntries((parts.notes ?? []).map((note) => [note.id, note]))
            }
        },
        { postable: { ready: true }, ...extra }
    );
    const store = storeWith(view);
    render(<App store={store} />);
    return store;
}

/** The comment card named `name`, or the `at`th of several with that name. */
function card(name: string | RegExp, at?: number): HTMLElement {
    if (at === undefined) return screen.getByRole('group', { name });
    return screen.getAllByRole('group', { name })[at]!;
}

describe('the scope and the density', () => {
    it("shows the ticket's scope, with no phases and a way to finish", () => {
        renderAnnotate();
        const scope = screen.getByRole('region', { name: 'Scope' });
        expect(within(scope).getByRole('link', { name: 'PLAT-412' })).toHaveAttribute(
            'href',
            'https://jira.example.com/browse/PLAT-412'
        );
        expect(within(scope).getByText('Cap the retry policy')).toBeInTheDocument();
        expect(screen.queryByRole('navigation', { name: 'Planning phases' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'End session…' })).toBeInTheDocument();
    });

    it('asks for the scope when no ticket was found, and sends what the author writes', async () => {
        renderAnnotate({ annotate: { scope: undefined } });
        expect(screen.getByText('No ticket found yet')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Set the scope' }));
        await userEvent.type(screen.getByRole('textbox', { name: 'Ticket' }), 'PLAT-9');
        await userEvent.type(
            screen.getByRole('textbox', { name: 'What it asks for, one line each' }),
            'Cap retries{enter}Log them'
        );
        await userEvent.click(screen.getByRole('button', { name: 'Save the scope' }));
        expect(posted).toEqual([{ type: 'scope.edit', scope: { ticket: 'PLAT-9', bullets: ['Cap retries', 'Log them'] } }]);
    });

    it('starts at normal and sends the density the author picks', async () => {
        renderAnnotate();
        expect(screen.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(screen.getByRole('button', { name: 'Heavy' }));
        expect(posted).toEqual([{ type: 'density.set', density: 'heavy' }]);
    });
});

describe('the comment cards', () => {
    it('shows only commented changes, lists the other files by name, and widens a card to the whole change', async () => {
        renderAnnotate({ annotations: [annotation('a1', 'why', 2)] });
        const why = card('Why comment');
        await waitFor(() => expect(why.textContent).toContain("log('retrying');"));
        expect(why.textContent).not.toContain('export const third');
        expect(within(why).getByText('Why a1.')).toBeInTheDocument();
        const files = screen.getByRole('region', { name: 'Files with no comment' });
        expect(within(files).getByTitle('src/policy.ts')).toBeInTheDocument();
        expect(within(files).getByTitle('src/api.ts')).toBeInTheDocument();
        expect(within(files).queryByTitle('src/retry.ts')).not.toBeInTheDocument();
        await userEvent.click(within(why).getByRole('button', { name: 'Show the whole change' }));
        expect(why.textContent).toContain('export const third = 3;');
    });

    it('drops a comment in one click with no confirmation, and with the D key while its card has focus', async () => {
        renderAnnotate({ annotations: [annotation('a1', 'why', 2), annotation('a2', 'moved', 3)] });
        await userEvent.click(within(card('Why comment')).getByRole('button', { name: 'Drop' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        const moved = card('Moved comment');
        moved.focus();
        fireEvent.keyDown(moved, { key: 'd' });
        expect(posted).toEqual([
            { type: 'annotation.mark', id: 'a1', dropped: true },
            { type: 'annotation.mark', id: 'a2', dropped: true }
        ]);
    });

    it('greys dropped comments in their own group, and brings one back', async () => {
        renderAnnotate({
            annotations: [annotation('a1', 'why', 2)],
            marks: { a1: { dropped: true, version: 1, at: NOW } }
        });
        const dropped = screen.getByRole('region', { name: 'Dropped comments' });
        const greyed = within(dropped).getByRole('group', { name: 'Why comment, dropped' });
        expect(greyed).toHaveClass('is-dropped');
        expect(within(screen.getByRole('region', { name: 'Comments' })).queryByRole('group')).not.toBeInTheDocument();
        await userEvent.click(within(greyed).getByRole('button', { name: 'Bring it back' }));
        expect(posted).toEqual([{ type: 'annotation.mark', id: 'a1', dropped: false }]);
    });

    it('rewords in place, with no sign-off and no percent-yours meter', async () => {
        renderAnnotate({ annotations: [annotation('a1', 'outOfScope', 2)] });
        const scoped = card('Out of scope comment');
        expect(within(scoped).getByText('Out of scope:')).toBeInTheDocument();
        await userEvent.click(within(scoped).getByRole('button', { name: 'Reword' }));
        expect(within(scoped).queryByLabelText('Sign-off added when posted')).not.toBeInTheDocument();
        act(() => {
            const editor = editorOf(within(scoped).getByRole('textbox'));
            editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: 'The log found the bug.' } });
        });
        await userEvent.click(within(scoped).getByRole('button', { name: 'Save' }));
        expect(posted).toEqual([{ type: 'annotation.mark', id: 'a1', text: 'The log found the bug.' }]);
        expect(document.body.textContent).not.toMatch(/% yours|Claude/);
    });

    it("flags a comment whose code changed, keeps the author's words, and offers the agent's new draft", async () => {
        renderAnnotate({
            annotations: [annotation('a1', 'why', 2, { text: 'A newer draft.', version: 2, flag: 'changed' })],
            marks: { a1: { text: 'My words.', version: 1, at: NOW } }
        });
        const why = card('Why comment');
        expect(within(why).getByText('Code changed')).toBeInTheDocument();
        expect(within(why).getByText('My words.')).toBeInTheDocument();
        expect(within(why).getByText('A newer draft.')).toBeInTheDocument();
        await userEvent.click(within(why).getByRole('button', { name: 'Use it' }));
        expect(posted).toEqual([{ type: 'annotation.mark', id: 'a1', text: null }]);
    });

    it("lists out of scope first and dropped ones last in the side list, with the author's own", () => {
        renderAnnotate({
            annotations: [
                annotation('a1', 'why', 1),
                annotation('a2', 'outOfScope', 9),
                annotation('a3', 'moved', 5),
                annotation('a4', 'outOfScope', 2)
            ],
            marks: { a2: { dropped: true, version: 1, at: NOW } },
            notes: [{ id: 'N-1', round: 1, anchor: { file: 'src/api.ts', side: 'new', start: 1 }, text: 'Keep it.', at: NOW }]
        });
        const side = screen.getByRole('navigation', { name: 'Comments' });
        expect(
            within(side)
                .getAllByRole('link')
                .map((link) => link.textContent)
        ).toEqual(['retry.ts:2Why a4.', 'retry.ts:5Why a3.', 'retry.ts:1Why a1.', 'api.ts:1Keep it.', 'retry.ts:9Why a2.']);
        expect(side.textContent).toMatch(/Out of scope 1.*Moved 1.*Why 1.*Yours 1.*Dropped 1/);
    });
});

describe('opinions, suggestions and pushback', () => {
    it("folds the agent's opinion under its comment with a Rework button, and never puts it in the comment", async () => {
        renderAnnotate({ annotations: [annotation('a1', 'why', 2, { opinion: 'This log could go.' })] });
        const why = card('Why comment');
        expect(within(why).getByText('Why a1.').closest('.bb-body')?.textContent).not.toContain('This log could go.');
        await userEvent.click(within(why).getByText("The agent's opinion, never posted"));
        await userEvent.click(within(why).getByRole('button', { name: 'Rework' }));
        expect(posted).toEqual([
            {
                type: 'comment.create',
                anchor: { target: 'annotation:a1' },
                intent: 'change',
                text: 'Rework it as you suggest: "This log could go."'
            }
        ]);
    });

    it('lists a suggestion with no comment apart from the comments', () => {
        renderAnnotate({
            annotations: [annotation('a1', 'why', 2), { ...annotation('s1', 'suggestion', 3), text: 'A leftover debug line?' }]
        });
        const suggestions = screen.getByRole('region', { name: 'Suggestions' });
        expect(within(suggestions).getByText('A leftover debug line?')).toBeInTheDocument();
        expect(
            within(screen.getByRole('region', { name: 'Comments' })).queryByText('A leftover debug line?')
        ).not.toBeInTheDocument();
    });

    it('pushes back on a whole file with no comment', async () => {
        renderAnnotate({ annotations: [annotation('a1', 'why', 2)] });
        const files = screen.getByRole('region', { name: 'Files with no comment' });
        await userEvent.click(within(files).getAllByRole('button', { name: 'Change this' })[0]!);
        const composer = screen.getByRole('dialog', { name: 'Comment' });
        act(() => editorOf(within(composer).getByRole('textbox')).dispatch({ changes: { from: 0, insert: 'Undo this file' } }));
        await userEvent.click(within(composer).getByRole('button', { name: 'Send' }));
        expect(posted).toEqual([
            { type: 'comment.create', anchor: { target: 'changed:src/policy.ts' }, intent: 'change', text: 'Undo this file' }
        ]);
    });

    it('files pushback under On the code in the side panel, and titles its thread so', async () => {
        renderAnnotate({ annotations: [annotation('a1', 'why', 2)], threads: [commentThread('C-1', 'annotation:a1')] });
        await userEvent.click(screen.getByRole('tab', { name: /Comments/ }));
        const pushback = screen.getByRole('region', { name: 'On the code' });
        await userEvent.click(within(pushback).getByRole('button', { name: /Please change/ }));
        expect(screen.getByRole('dialog', { name: 'Comment on the code' })).toBeInTheDocument();
    });

    it('offers no pushback or rework while rework is off, and says why', () => {
        renderAnnotate({
            annotate: { reworkOff: 'Rework needs feature/retry-policy checked out, and this checkout is on main.' },
            annotations: [annotation('a1', 'why', 2, { opinion: 'This log could go.' })]
        });
        expect(screen.getByText('Rework is off')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Change this' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Commit and push' })).not.toBeInTheDocument();
    });
});

describe('posting', () => {
    it('blocks Post while the PR has not got the code, and asks the agent to commit and push', async () => {
        renderAnnotate({
            annotate: { head: { state: 'behind', at: NOW } },
            annotations: [annotation('a1', 'why', 2)]
        });
        expect(screen.getAllByText('Not pushed yet').length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: 'Post' })).toBeDisabled();
        await userEvent.click(screen.getAllByRole('button', { name: 'Commit and push' })[0]!);
        await userEvent.click(screen.getAllByRole('button', { name: 'Check again' })[0]!);
        expect(posted).toEqual([{ type: 'push.request' }, { type: 'head.check' }]);
    });

    it('posts the kept comments live and resolved, saying each emails the reviewers', async () => {
        renderAnnotate({
            annotations: [annotation('a1', 'why', 2), annotation('a2', 'why', 3)],
            marks: { a2: { dropped: true, version: 1, at: NOW } }
        });
        expect(screen.getByText('Ready to post 1 comment')).toBeInTheDocument();
        expect(screen.getByText(/published on Bitbucket at once and resolved.*Each one emails/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Post' }));
        expect(posted).toEqual([{ type: 'annotations.post' }]);
    });

    it('before posting, says the agent is still writing and how many comments are not opened yet, and Post asks nothing more', async () => {
        renderAnnotate(
            { annotations: [annotation('a1', 'why', 2), annotation('a2', 'why', 3)] },
            {
                agent: { mode: 'push', working: true, queued: 0 },
                activity: [
                    { id: 2, at: NOW, title: 'Drafted a comment', ref: 'annotation:a2' },
                    { id: 1, at: NOW, title: 'Drafted a comment', ref: 'annotation:a1' }
                ]
            }
        );
        expect(screen.getByText(/to keep their inboxes quiet/)).toBeInTheDocument();
        expect(screen.getByText('The agent is still writing comments. 2 comments not opened yet.')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Post' }));
        expect(posted).toEqual([{ type: 'annotations.post' }]);
    });

    it('says nothing more before posting once the agent is done and every comment has been opened', () => {
        renderAnnotate({ annotations: [annotation('a1', 'why', 2)] });
        expect(screen.queryByText(/still writing|not opened yet/)).not.toBeInTheDocument();
    });

    it('counts a comment posted but not resolved as failed, so Retry resolves it', () => {
        renderAnnotate({
            annotate: {
                posting: { state: 'partial', at: NOW },
                posts: {
                    'annotation:a1': { id: 101, body: 'Why a1.', resolved: true, at: NOW },
                    'annotation:a2': {
                        id: 102,
                        body: 'Why a2.',
                        error: 'Posted, but not resolved: Bitbucket answered 500',
                        at: NOW
                    }
                }
            },
            annotations: [annotation('a1', 'why', 2), annotation('a2', 'why', 3)]
        });
        expect(screen.getByText('Posted 1 of 2')).toBeInTheDocument();
        expect(screen.getByText('1 comment failed; Retry sends only that one.')).toBeInTheDocument();
        const unresolved = card('Why comment', 1);
        expect(within(unresolved).getByRole('alert')).toHaveTextContent('Posted, but not resolved');
        expect(within(unresolved).queryByText(/^Posted/, { selector: '.posted-mark' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
    });

    it('asks what to do with comments on lines the PR changed since', async () => {
        renderAnnotate({
            annotate: { posting: { state: 'moved', at: NOW, moved: { head: 'h2', keys: ['annotation:a1'] } } },
            annotations: [annotation('a1', 'why', 2)]
        });
        await userEvent.selectOptions(screen.getByRole('combobox', { name: 'What to do with annotation:a1' }), 'drop');
        await userEvent.click(screen.getByRole('button', { name: 'Post' }));
        expect(posted).toEqual([{ type: 'annotations.post', choices: { 'annotation:a1': 'drop' } }]);
    });

    it('is read-only once posted, with no Drop and no Post', () => {
        renderAnnotate({
            annotate: { postedAt: NOW, posts: { 'annotation:a1': { id: 101, body: 'Why a1.', resolved: true, at: NOW } } },
            annotations: [annotation('a1', 'why', 2)]
        });
        expect(screen.getByText('Posted 1 comment')).toBeInTheDocument();
        expect(within(card('Why comment')).getByText('Posted and resolved')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Drop' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Post' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Open in Bitbucket' })).toBeInTheDocument();
    });

    it('copies a branch with no PR as Markdown, sending nothing', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        renderAnnotate({
            annotate: { target: { kind: 'branch', branch: 'feature/retry-policy', base: 'main' } },
            annotations: [annotation('a1', 'outOfScope', 2)]
        });
        await userEvent.click(screen.getByRole('button', { name: 'Copy as Markdown' }));
        expect(writeText).toHaveBeenCalledWith(
            '# Comments on Cap retries\n\n### `src/retry.ts:2`\n\n**Out of scope:** Why a1.\n'
        );
        expect(posted).toEqual([]);
    });
});
