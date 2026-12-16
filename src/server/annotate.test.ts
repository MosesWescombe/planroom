import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { annotateComments, postableComments } from '../shared/annotate.js';
import type { AgentEvent } from '../shared/events.js';
import {
    connect,
    defined,
    eventually,
    fakeBitbucket,
    gitRepo,
    rejection,
    reviewHostWith,
    tempRepo
} from '../test/serverHelpers.js';
import { mapSpan } from './annotate.js';
import { git } from './worktree.js';

const retry = (attempts: number, extra = '') =>
    `${extra}export function retry() {\n    const limit = ${attempts};\n    log('retrying');\n    return limit;\n}\n`;
const ORIGIN = 'git@bitbucket.org:acme/api.git';
const LINK = 'https://bitbucket.org/acme/api/pull-requests/412';
const AZURE_ORIGIN = 'https://dev.azure.com/acme/Platform/_git/api';

/**
 * A clone of a repo whose `feature/retry-policy` branch caps the retries and adds a file, with origin naming Bitbucket
 * and git fetching from the stand-in. `checkout` puts the clone on the PR's branch.
 */
async function annotateRepo(checkout = true, origin = ORIGIN) {
    const remote = await gitRepo();
    await remote.commit({ 'src/retry.ts': retry(3), 'src/api.ts': 'export const api = 1;\n' }, 'base');
    await remote.run(['checkout', '--quiet', '-b', 'feature/retry-policy']);
    const head = await remote.commit({ 'src/retry.ts': retry(2), 'src/policy.ts': 'export const max = 2;\n' }, 'cap retries');
    await remote.run(['checkout', '--quiet', 'main']);
    const main = (await remote.run(['rev-parse', 'main'])).trim();
    const dir = join(await tempRepo(), 'clone');
    await git(remote.dir, ['clone', '--quiet', remote.dir, dir]);
    await git(dir, ['config', 'remote.origin.url', origin]);
    await git(dir, ['config', `url.${remote.dir}.insteadOf`, origin]);
    await git(dir, ['config', 'user.email', 'dev@example.com']);
    await git(dir, ['config', 'user.name', 'Dev']);
    if (checkout) await git(dir, ['checkout', '--quiet', '-b', 'feature/retry-policy', 'origin/feature/retry-policy']);
    return { remote, dir, head, main };
}

/** An annotate server over a clone, its fake Bitbucket pointing at the PR's head, and its preferences file. */
async function annotateServer(options: { checkout?: boolean; prefs?: string; origin?: string } = {}) {
    const setup = await annotateRepo(options.checkout, options.origin);
    const fake = fakeBitbucket();
    fake.pr.source.commit = setup.head.slice(0, 12);
    fake.pr.destination.commit = setup.main.slice(0, 12);
    const prefs = options.prefs ?? join(await tempRepo(), 'planroom', 'review.json');
    const server = await connect({ kind: 'annotate', repoRoot: setup.dir, reviewHost: reviewHostWith(fake, prefs) });
    const emit = (events: AgentEvent[]) => server.call('planroom_emit', { events });
    const session = () => defined(server.planroom.session, 'the annotate session');
    const page = (request: Record<string, unknown>) => session().handlePage(request);
    const state = () => session().current;
    return { ...server, ...setup, fake, prefs, emit, session, page, state };
}

/** A comment on lines of `src/retry.ts`. */
function why(id: string, start: number, end = start, text = 'Two retries keep a failed sync under the timeout.'): AgentEvent {
    return {
        type: 'annotation.upsert',
        annotation: { id, kind: 'why', anchor: { file: 'src/retry.ts', side: 'new', start, end }, text }
    };
}

/** Commit what the clone holds and push it to the PR's branch, so the PR head has it. */
async function push(dir: string): Promise<string> {
    await git(dir, ['add', '-A']);
    await git(dir, ['commit', '--quiet', '-m', 'rework']);
    await git(dir, ['push', '--quiet', 'origin', 'feature/retry-policy']);
    return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}

describe('opening an annotation', () => {
    it('opens the PR with its branch checked out, snapshotting uncommitted edits without touching the branch', async () => {
        const server = await annotateRepo();
        await writeFile(join(server.dir, 'src/retry.ts'), retry(2, '// Capped for the sync timeout.\n'));
        await git(server.dir, ['add', 'src/retry.ts']);
        await writeFile(join(server.dir, 'src/new.ts'), 'export const fresh = true;\n');
        const before = {
            head: (await git(server.dir, ['rev-parse', 'HEAD'])).trim(),
            staged: await git(server.dir, ['diff', '--cached', '--name-only']),
            status: await git(server.dir, ['status', '--porcelain'])
        };
        const fake = fakeBitbucket();
        fake.pr.source.commit = server.head.slice(0, 12);
        fake.pr.destination.commit = server.main.slice(0, 12);
        const prefs = join(await tempRepo(), 'planroom', 'review.json');
        const client = await connect({ kind: 'annotate', repoRoot: server.dir, reviewHost: reviewHostWith(fake, prefs) });
        const { body } = await client.call('planroom_annotate', { target: LINK });

        expect(body).toMatchObject({
            annotateId: 'pr-412',
            resumed: false,
            snapshot: 1,
            density: 'normal',
            rework: { on: true }
        });
        expect(body.files.map((file: { path: string }) => file.path).sort()).toEqual([
            'src/new.ts',
            'src/policy.ts',
            'src/retry.ts'
        ]);
        expect(await git(server.dir, ['show', `${body.diff.head}:src/retry.ts`])).toContain('Capped for the sync timeout');
        expect(await git(server.dir, ['rev-parse', 'HEAD'])).toBe(`${before.head}\n`);
        expect(await git(server.dir, ['diff', '--cached', '--name-only'])).toBe(before.staged);
        expect(await git(server.dir, ['status', '--porcelain'])).toBe(before.status);
        expect(await git(server.dir, ['rev-parse', 'refs/planroom/annotate/pr-412/1'])).toBe(`${body.diff.head}\n`);
    });

    it("annotates the PR's last commit read-only for rework when another branch is checked out", async () => {
        const server = await annotateServer({ checkout: false });
        const { body } = await server.call('planroom_annotate', { target: LINK });
        expect(body.rework.off).toMatch(/Rework needs feature\/retry-policy checked out, and this checkout is on main/);
        expect(body.diff.head).toBe(server.head);
        expect((await server.emit([{ type: 'snapshot.take', reason: 'rework' }])).body.issues[0].message).toMatch(
            /Rework needs feature\/retry-policy/
        );
        expect((await rejection(server.page({ type: 'push.request' }))).message).toMatch(/Rework needs/);
    });

    it('opens a branch with no PR, which copies its comments instead of posting them', async () => {
        const server = await annotateServer();
        const { body } = await server.call('planroom_annotate', { target: 'feature/retry-policy' });
        expect(body).toMatchObject({ annotateId: 'branch-feature-retry-policy', target: { kind: 'branch' } });
        await server.emit([why('a1', 2)]);
        expect((await rejection(server.page({ type: 'annotations.post' }))).message).toMatch(/copy the comments as Markdown/);
    });

    it('resumes with the marks restored until posted', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.emit([why('a1', 2)]);
        await server.page({ type: 'annotation.mark', id: 'a1', dropped: true });
        await server.planroom.close();
        const again = await connect({
            kind: 'annotate',
            repoRoot: server.dir,
            reviewHost: reviewHostWith(server.fake, server.prefs)
        });
        const { body } = await again.call('planroom_annotate', { target: LINK });
        expect(body.resumed).toBe(true);
        expect(body.annotations).toEqual([expect.objectContaining({ id: 'a1', dropped: true })]);
    });

    it('starts at the density the author chose last', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.page({ type: 'density.set', density: 'heavy' });
        expect(JSON.parse(await readFile(join(server.prefs, '..', 'annotate.json'), 'utf8'))).toEqual({ density: 'heavy' });
        const other = await annotateServer({ prefs: server.prefs });
        expect((await other.call('planroom_annotate', { target: LINK })).body.density).toBe('heavy');
        const { body } = await server.call('planroom_wait', { after: 0, timeoutSec: 1 });
        expect(body.events).toEqual([expect.objectContaining({ type: 'density.set', density: 'heavy', from: 'normal' })]);
    });
});

describe('the branch and its PR', () => {
    it('switches a branch to its PR, keeping its comments, and asks the agent to commit and push on request', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: 'feature/retry-policy' });
        await server.emit([why('a1', 2)]);
        await server.page({ type: 'push.request' });
        server.fake.open['feature/retry-policy'] = 412;
        await server.page({ type: 'review.retarget', pr: '' });
        expect(server.state().annotate).toMatchObject({
            target: { kind: 'pr', number: 412 },
            switched: { branch: 'feature/retry-policy' }
        });
        expect(postableComments(server.state()).map((comment) => comment.key)).toEqual(['annotation:a1']);
        const { body } = await server.call('planroom_wait', { after: 0, timeoutSec: 1 });
        expect(body.events).toMatchObject([
            { type: 'push.request', branch: 'feature/retry-policy' },
            { type: 'review.retarget', target: { kind: 'pr', number: 412 } }
        ]);
        expect(await rejection(server.page({ type: 'review.retarget', pr: '412' }))).toMatchObject({ status: 409 });
    });

    it('hands the page to another target, which then opens on its own', async () => {
        const server = await annotateServer();
        const first = (await server.call('planroom_annotate', { target: LINK })).body;
        const second = (await server.call('planroom_annotate', { target: 'feature/retry-policy', local: true })).body;
        expect(second).toMatchObject({ annotateId: 'branch-feature-retry-policy', url: first.url, resumed: false });
        expect(server.state().annotate?.target.kind).toBe('branch');
    });
});

describe('scope and comments', () => {
    it('sets the scope from the ticket until the author edits it', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        const scope = { ticket: 'PLAT-412', title: 'Cap retries', bullets: ['Cap the retry policy'] };
        expect((await server.emit([{ type: 'scope.set', scope }])).isError).toBe(false);
        await server.page({ type: 'scope.edit', scope: { ...scope, bullets: ['Cap the retry policy', 'Log retries'] } });
        const refused = await server.emit([{ type: 'scope.set', scope }]);
        expect(refused.body.issues[0].message).toMatch(/the author edited the scope/);
        expect(server.state().annotate?.scope?.bullets).toEqual(['Cap the retry policy', 'Log retries']);
    });

    it('drafts comments on the diff with their code, and refuses lines that are not there', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        expect((await server.emit([why('a1', 2)])).isError).toBe(false);
        expect(server.state().annotations.a1).toMatchObject({ version: 1, snapshot: 1, code: ['    const limit = 2;'] });
        const outside = await server.emit([
            {
                type: 'annotation.upsert',
                annotation: { id: 'a2', kind: 'why', anchor: { file: 'README.md', side: 'new', start: 1 }, text: 'Why.' }
            }
        ]);
        expect(outside.body.issues[0].message).toMatch(/README.md is not in snapshot 1's diff/);
        expect((await server.emit([why('a3', 90)])).body.issues[0].message).toMatch(/names no lines of the file/);
    });

    it('keeps a drop through a re-draft and a withdrawal, and offers a new draft beside a reword', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.emit([why('a1', 2), why('a2', 3, 3, 'Logs each retry for the support team.')]);
        await server.page({ type: 'annotation.mark', id: 'a1', dropped: true });
        await server.page({ type: 'annotation.mark', id: 'a2', text: 'Support asked for this log line.' });
        await server.emit([why('a1', 2, 2, 'A tighter cap.'), why('a2', 3, 3, 'Logs each retry.')]);
        await server.emit([{ type: 'annotation.withdraw', id: 'a1', reason: 'not needed' }]);
        expect(server.state().annotationMarks.a1).toMatchObject({ dropped: true });
        await server.emit([why('a1', 2)]);
        const comments = annotateComments(server.state());
        expect(comments.find((comment) => comment.key === 'annotation:a1')).toMatchObject({ dropped: true });
        expect(comments.find((comment) => comment.key === 'annotation:a2')).toMatchObject({
            text: 'Support asked for this log line.',
            reworded: true,
            offered: 'Logs each retry.'
        });
    });

    it('tags moved and out-of-scope comments, adds no sign-off, and keeps suggestions and opinions out of Post', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.emit([
            {
                type: 'annotation.upsert',
                annotation: {
                    id: 'a1',
                    kind: 'outOfScope',
                    anchor: { file: 'src/retry.ts', side: 'new', start: 3 },
                    text: 'The log helped find the bug.',
                    opinion: 'This could be its own PR.'
                }
            },
            {
                type: 'annotation.upsert',
                annotation: {
                    id: 's1',
                    kind: 'suggestion',
                    anchor: { file: 'src/policy.ts', side: 'new' },
                    text: 'Leftover constant?'
                }
            }
        ]);
        const comments = postableComments(server.state());
        expect(comments.map((comment) => comment.key)).toEqual(['annotation:a1']);
        expect(comments[0]?.body).toBe('**Out of scope:** The log helped find the bug.');
    });
});

describe('snapshots', () => {
    it('moves comments with their lines, flags changed and removed ones, and keeps the author words', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.emit([why('change', 2), why('shift', 3), why('gone', 4)]);
        await server.page({ type: 'annotation.mark', id: 'change', text: 'My own words.' });
        // Two lines on top, line 2 rewritten, line 3 kept, line 4 deleted.
        await writeFile(
            join(server.dir, 'src/retry.ts'),
            `// one\n// two\nexport function retry() {\n    const limit = 2 + 0;\n    log('retrying');\n}\n`
        );
        const { body } = await server.emit([{ type: 'snapshot.take', reason: 'split the log' }]);
        expect(body.snapshot).toMatchObject({ taken: true, snapshot: 2 });
        expect(body.snapshot.moved).toEqual(expect.arrayContaining(['shift']));
        expect(body.snapshot.flagged).toContain('change');
        expect(body.snapshot.orphaned).toContain('gone');
        const { annotations } = server.state();
        expect(annotations.shift).toMatchObject({ anchor: { start: 5, end: 5 }, snapshot: 2, code: ["    log('retrying');"] });
        expect(annotations.change).toMatchObject({ anchor: { start: 4, end: 4 } });
        expect(annotations.shift?.flag).toBeUndefined();
        expect(annotations.change?.flag).toBe('changed');
        expect(annotations.gone).toMatchObject({ anchor: { file: 'src/retry.ts' }, flag: 'orphaned' });
        expect(annotateComments(server.state()).find((comment) => comment.key === 'annotation:change')?.text).toBe(
            'My own words.'
        );
        expect(body.flagged).toEqual(expect.arrayContaining(['change', 'gone']));
    });

    it('takes no snapshot when nothing changed', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        const { body } = await server.emit([{ type: 'snapshot.take', reason: 'nothing' }]);
        expect(body.snapshot).toMatchObject({ taken: false, snapshot: 1 });
        expect(server.state().annotate?.snapshots).toHaveLength(1);
    });

    it('hints at code that moved', async () => {
        const server = await annotateServer();
        const block = 'const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\n';
        await git(server.dir, ['checkout', '--quiet', 'main']);
        await writeFile(join(server.dir, 'src/api.ts'), `export const api = 1;\n${block}`);
        await git(server.dir, ['commit', '--quiet', '-am', 'block']);
        // The branch is annotated against its merge base with origin's default branch.
        await git(server.dir, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
        await git(server.dir, ['checkout', '--quiet', '-b', 'feature/move']);
        await writeFile(join(server.dir, 'src/api.ts'), 'export const api = 1;\n');
        await writeFile(join(server.dir, 'src/moved.ts'), block);
        await writeFile(join(server.dir, 'src/two.ts'), 'const x = 1;\nconst y = 2;\n');
        const { body } = await server.call('planroom_annotate', { target: 'feature/move', local: true });
        expect(body.moves).toEqual(['src/api.ts:2-5 (old) -> src/moved.ts:1-4']);
    });

    it('deletes its snapshot refs when the author ends it', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.page({ type: 'session.end' });
        expect(await git(server.dir, ['for-each-ref', 'refs/planroom/annotate/'])).toBe('');
    });
});

describe('posting', () => {
    it('waits while the PR has not got the snapshot, then posts live and resolved once the same code is pushed', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await writeFile(join(server.dir, 'src/retry.ts'), retry(2, '// Capped.\n'));
        await server.emit([{ type: 'snapshot.take', reason: 'comment' }, why('a1', 3)]);
        await server.page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.posting?.state).toBe('behind'));
        expect(server.fake.created).toEqual([]);

        server.fake.pr.source.commit = await push(server.dir);
        await server.page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.postedAt).toBeDefined());
        expect(server.fake.created).toEqual([
            expect.objectContaining({ id: 101, body: 'Two retries keep a failed sync under the timeout.', pending: false })
        ]);
        expect(server.fake.resolvedComments).toEqual([101]);
        expect(server.state().annotate?.posts['annotation:a1']).toMatchObject({ id: 101, resolved: true });
        expect(server.fake.tasks).toEqual([]);
        expect((await rejection(server.page({ type: 'annotation.mark', id: 'a1', dropped: true }))).message).toMatch(/read-only/);
    });

    it('asks to re-anchor, drop or post anyway when the PR moved on, and drops what the author drops', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.emit([why('a1', 3), why('a2', 2)]);
        await writeFile(join(server.dir, 'src/retry.ts'), retry(2).replace("log('retrying')", "log('again')"));
        server.fake.pr.source.commit = await push(server.dir);
        await server.page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.posting?.state).toBe('moved'));
        expect(server.state().annotate?.posting?.moved?.keys).toEqual(['annotation:a1']);
        await server.page({ type: 'annotations.post', choices: { 'annotation:a1': 'drop' } });
        await eventually(() => expect(server.state().annotate?.postedAt).toBeDefined());
        expect(server.fake.created.map((comment) => comment.anchor?.start)).toEqual([2]);
    });

    it('records each id as it lands, so a retry sends only what failed', async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.emit([why('a1', 2), why('a2', 3, 3, 'Logs each retry.')]);
        server.fake.fail = (attempt) => (attempt === 2 ? new Error('Bitbucket said no') : undefined);
        await server.page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.posting?.state).toBe('partial'));
        expect(server.fake.created).toHaveLength(1);
        server.fake.fail = undefined;
        await server.page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.postedAt).toBeDefined());
        expect(server.fake.created.map((comment) => comment.body)).toEqual([
            'Two retries keep a failed sync under the timeout.',
            'Logs each retry.'
        ]);
        expect(server.fake.resolvedComments).toEqual([101, 102]);
        const { body } = await server.call('planroom_wait', { after: 0, timeoutSec: 1 });
        expect(body.events.filter((event: { type: string }) => event.type === 'annotate.posted')).toEqual([
            expect.objectContaining({ posted: 1, total: 2, failed: ['annotation:a2'] }),
            expect.objectContaining({ posted: 2, total: 2, failed: [] })
        ]);
    });

    it('posts each kept comment live and resolved on Azure DevOps as previewed, sending no task, drop, opinion or suggestion', async () => {
        const server = await annotateServer({ origin: AZURE_ORIGIN });
        delete server.fake.createTask;
        delete server.fake.resolveTask;
        await server.call('planroom_annotate', { target: `${AZURE_ORIGIN}/pullrequest/412` });
        await server.emit([
            {
                type: 'annotation.upsert',
                annotation: {
                    id: 'a1',
                    kind: 'why',
                    anchor: { file: 'src/retry.ts', side: 'new', start: 2, end: 3 },
                    text: 'Two retries keep a failed sync under the timeout.',
                    opinion: 'The limit could live in the policy file.'
                }
            },
            why('a2', 4, 4, 'Returns the cap for the caller.'),
            {
                type: 'annotation.upsert',
                annotation: {
                    id: 's1',
                    kind: 'suggestion',
                    anchor: { file: 'src/retry.ts', side: 'new', start: 3 },
                    text: 'A leftover log line?'
                }
            }
        ]);
        await server.page({ type: 'annotation.mark', id: 'a2', dropped: true });
        const previewed = postableComments(server.state());
        await server.page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.postedAt).toBeDefined());

        // Azure DevOps comments on any line, so the range keeps its lines and gets no "Lines 2-3:" opener.
        expect(server.fake.created.map(({ body, anchor, pending }) => ({ body, anchor, pending }))).toEqual([
            {
                body: 'Two retries keep a failed sync under the timeout.',
                anchor: { file: 'src/retry.ts', side: 'new', start: 2, end: 3 },
                pending: false
            }
        ]);
        expect(previewed.map((comment) => comment.body)).toEqual([server.fake.created[0]?.body]);
        expect(server.fake.resolvedComments).toEqual([server.fake.created[0]?.id]);
        expect(server.fake.tasks).toEqual([]);
    });

    it("brings the author's deleted comment back with its id and text", async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.page({ type: 'note.save', anchor: { file: 'src/retry.ts', side: 'new', start: 2 }, text: 'Keep this' });
        const [note] = Object.values(server.state().notes);
        await server.page({ type: 'note.delete', id: note?.id });
        expect(server.state().notes).toEqual({});
        await server.page({ type: 'note.restore', id: note?.id });
        expect(Object.values(server.state().notes)).toEqual([note]);
    });

    it("posts the author's own comment exactly as written", async () => {
        const server = await annotateServer();
        await server.call('planroom_annotate', { target: LINK });
        await server.page({
            type: 'note.save',
            anchor: { file: 'src/retry.ts', side: 'new', start: 2, end: 3 },
            text: 'Keep this for the mobile app'
        });
        await server.page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.postedAt).toBeDefined());
        expect(server.fake.created).toEqual([
            expect.objectContaining({
                body: 'Lines 2-3:\n\nKeep this for the mobile app',
                anchor: { file: 'src/retry.ts', side: 'new', start: 2, end: 3 },
                lastLine: "    log('retrying');"
            })
        ]);
    });
});

describe('following lines through a rework', () => {
    it('shifts lines past insertions and deletions above them, with no flag', () => {
        const hunks = [
            { oldStart: 2, oldCount: 0, newStart: 3, newCount: 4 },
            { oldStart: 10, oldCount: 6, newStart: 15, newCount: 0 }
        ];
        expect(mapSpan(hunks, 40, 44)).toEqual({ start: 38, end: 42, changed: false, gone: false });
    });

    it('flags lines a hunk rewrote, and lines with new lines put among them', () => {
        expect(mapSpan([{ oldStart: 41, oldCount: 1, newStart: 41, newCount: 2 }], 40, 44)).toMatchObject({
            start: 40,
            end: 45,
            changed: true,
            gone: false
        });
        expect(mapSpan([{ oldStart: 42, oldCount: 0, newStart: 43, newCount: 1 }], 40, 44)).toMatchObject({ changed: true });
        expect(mapSpan([{ oldStart: 44, oldCount: 0, newStart: 45, newCount: 1 }], 40, 44)).toMatchObject({ changed: false });
    });

    it('calls lines gone only when every one was deleted with nothing in its place', () => {
        expect(mapSpan([{ oldStart: 40, oldCount: 5, newStart: 39, newCount: 0 }], 40, 44)).toMatchObject({ gone: true });
        expect(mapSpan([{ oldStart: 40, oldCount: 2, newStart: 39, newCount: 0 }], 40, 44)).toMatchObject({
            start: 40,
            end: 42,
            changed: true,
            gone: false
        });
    });
});

/**
 * One annotation end to end: the agent drives the MCP tools through the in-memory client, the page posts to the real
 * HTTP server with fetch and reads the snapshot's diff from it, and Post reaches the injected host.
 */
describe('Annotations end to end', () => {
    it('opens, scopes, drafts, drops, pushes back, reworks, snapshots and posts', async () => {
        const server = await annotateServer();
        const opened = (await server.call('planroom_annotate', { target: LINK })).body;
        const page = async (event: Record<string, unknown>) => {
            const res = await fetch(`${opened.url}api/events`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(event)
            });
            expect(res.status, JSON.stringify(await res.json())).toBe(200);
        };
        let cursor = 0;
        const next = async () => {
            const { body } = await server.call('planroom_wait', { after: cursor, timeoutSec: 5 });
            cursor = body.cursor;
            return body.events;
        };

        // The agent sets the scope and drafts two comments.
        await server.emit([
            { type: 'scope.set', scope: { ticket: 'PLAT-412', title: 'Cap retries', bullets: ['Cap the retry policy'] } },
            why('cap', 2),
            {
                type: 'annotation.upsert',
                annotation: {
                    id: 'log',
                    kind: 'outOfScope',
                    anchor: { file: 'src/retry.ts', side: 'new', start: 3 },
                    text: 'The log line found the bug.',
                    opinion: 'This log line could go.'
                }
            }
        ]);

        // The author drops one and pushes back on the other's opinion.
        await page({ type: 'annotation.mark', id: 'log', dropped: true });
        await page({
            type: 'comment.create',
            anchor: { target: 'annotation:log' },
            intent: 'change',
            text: 'Rework: remove the log.'
        });
        // The drop is quiet: it reaches the agent with the pushback, not on its own.
        expect(await next()).toMatchObject([
            { type: 'annotation.mark', id: 'log', dropped: true },
            { type: 'comment.create', anchor: { target: 'annotation:log' }, intent: 'change' }
        ]);

        // The agent reworks the code, signals a snapshot, withdraws the dropped comment and replies.
        await writeFile(
            join(server.dir, 'src/retry.ts'),
            'export function retry() {\n    const limit = 2;\n    return limit;\n}\n'
        );
        const reworked = await server.emit([
            { type: 'snapshot.take', reason: 'removed the log line' },
            { type: 'annotation.withdraw', id: 'log', reason: 'the log line is gone' },
            { type: 'comment.reply', threadId: 'C-1', text: 'Removed it.' }
        ]);
        expect(reworked.body.snapshot).toMatchObject({ taken: true, snapshot: 2 });
        const diff = await (await fetch(`${opened.url}api/review/diff?round=2&file=src/retry.ts`)).json();
        expect(diff.patch).toContain("-    log('retrying');");
        expect(diff.patch).not.toContain("+    log('retrying');");

        // The author pushes the rework and posts: only the kept comment goes, unsigned.
        server.fake.pr.source.commit = await push(server.dir);
        await page({ type: 'annotations.post' });
        await eventually(() => expect(server.state().annotate?.postedAt).toBeDefined());
        expect(server.fake.created).toEqual([
            expect.objectContaining({ body: 'Two retries keep a failed sync under the timeout.', pending: false })
        ]);
        expect((await next()).map((event: { type: string }) => event.type)).toEqual(['annotate.posted']);
    });
});
