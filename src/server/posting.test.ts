import { describe, expect, it } from 'vitest';
import { fakeBitbucket, gitRepo } from '../test/serverHelpers.js';
import { HostError, type PullRequestRef } from './hosts.js';
import { commitCheck, type Placed, type Postable, sendComments } from './posting.js';

const PR: PullRequestRef = { host: 'bitbucket', workspace: 'acme', repo: 'api', number: 412 };

/** A repo with one file of five lines, and the ends of its one commit's diff. */
async function fiveLines() {
    const repo = await gitRepo();
    const head = await repo.commit({ 'src/retry.ts': 'one\ntwo\nthree\nfour\nfive\n' }, 'base');
    return { repo, ends: { base: head, head } };
}

/** A comment on lines `start` to `end` of `src/retry.ts`. */
function comment(key: string, start: number, end = start): Postable {
    const anchor = { file: 'src/retry.ts', side: 'new' as const, start, end };
    return { key, anchor, placed: anchor, body: `Body ${key}.` };
}

describe('the posting loop', () => {
    it('sends each comment in order with its last line, and records each one the moment it lands', async () => {
        const { repo, ends } = await fiveLines();
        const fake = fakeBitbucket();
        const recorded: string[] = [];
        const sent = await sendComments(repo.dir, fake, {
            pr: PR,
            comments: [comment('a', 2, 3), comment('b', 5)],
            sent: {},
            pending: true,
            choices: {},
            place: async (each): Promise<Placed> => ({ ...(each.placed ? { anchor: each.placed } : {}), body: each.body, ends }),
            record: async (key) => void recorded.push(`${key}:${fake.created.length}`),
            closed: () => false
        });
        expect(fake.created).toEqual([
            expect.objectContaining({ body: 'Body a.', lastLine: 'three', pending: true }),
            expect.objectContaining({ body: 'Body b.', lastLine: 'five', pending: true })
        ]);
        expect(recorded).toEqual(['a:1', 'b:2']);
        expect(sent).toMatchObject({ a: { id: 101 }, b: { id: 102 } });
        expect(fake.resolvedComments).toEqual([]);
    });

    it('resolves each comment the moment it is created, when asked, recording both steps', async () => {
        const { repo, ends } = await fiveLines();
        const fake = fakeBitbucket();
        const recorded: string[] = [];
        const sent = await sendComments(repo.dir, fake, {
            pr: PR,
            comments: [comment('a', 2), comment('b', 5)],
            sent: {},
            pending: false,
            resolve: true,
            choices: {},
            place: async (each): Promise<Placed> => ({ body: each.body, ends }),
            record: async (key, post) => void recorded.push(`${key}:${post.resolved ? 'resolved' : 'created'}`),
            closed: () => false
        });
        expect(fake.calls).toEqual(['createComment', 'resolveComment', 'createComment', 'resolveComment']);
        expect(fake.resolvedComments).toEqual([101, 102]);
        expect(recorded).toEqual(['a:created', 'a:resolved', 'b:created', 'b:resolved']);
        expect(sent).toMatchObject({ a: { id: 101, resolved: true }, b: { id: 102, resolved: true } });
    });

    it('keeps a comment posted but not resolved as failed, and a retry only resolves it', async () => {
        const { repo, ends } = await fiveLines();
        const fake = fakeBitbucket();
        const resolveComment = fake.resolveComment;
        fake.resolveComment = async () => {
            throw new HostError('Bitbucket answered 500: try later', 500);
        };
        const sending = {
            pr: PR,
            pending: false,
            resolve: true,
            choices: {},
            place: async (each: Postable): Promise<Placed> => ({ body: each.body, ends }),
            record: async () => undefined,
            closed: () => false
        };
        // `b` was created by a Post that stopped before resolving it.
        const first = await sendComments(repo.dir, fake, {
            ...sending,
            comments: [comment('a', 2), comment('b', 3)],
            sent: { b: { id: 8, body: 'Body b.', at: '' } }
        });
        expect(first).toMatchObject({
            a: { id: 101, error: 'Posted, but not resolved: Bitbucket answered 500: try later' },
            b: { id: 8, error: 'Posted, but not resolved: Bitbucket answered 500: try later' }
        });

        fake.resolveComment = resolveComment;
        const retried = await sendComments(repo.dir, fake, {
            ...sending,
            comments: [comment('a', 2), comment('b', 3)],
            sent: first ?? {}
        });
        expect(fake.created).toHaveLength(1);
        expect(fake.resolvedComments).toEqual([101, 8]);
        expect(retried?.a).toEqual({ id: 101, body: 'Body a.', resolved: true, at: first?.a?.at });
        expect(retried?.b).toEqual({ id: 8, body: 'Body b.', resolved: true, at: '' });
    });

    it('counts a comment the host says is resolved already as resolved', async () => {
        const { repo, ends } = await fiveLines();
        const fake = fakeBitbucket();
        fake.resolveComment = async () => {
            throw new HostError('Bitbucket answered 409: already resolved', 409);
        };
        const sent = await sendComments(repo.dir, fake, {
            pr: PR,
            comments: [comment('a', 2)],
            sent: { a: { id: 9, body: 'Body a.', error: 'Posted, but not resolved: timed out', at: '' } },
            pending: false,
            resolve: true,
            choices: {},
            place: async (each): Promise<Placed> => ({ body: each.body, ends }),
            record: async () => undefined,
            closed: () => false
        });
        expect(fake.created).toEqual([]);
        expect(sent?.a).toEqual({ id: 9, body: 'Body a.', resolved: true, at: '' });
    });

    it('skips what an earlier Post sent or dropped, records a drop without sending it, and keeps a failure for a retry', async () => {
        const { repo, ends } = await fiveLines();
        const fake = fakeBitbucket();
        fake.fail = () => new Error('Bitbucket said no');
        const sent = await sendComments(repo.dir, fake, {
            pr: PR,
            comments: [comment('done', 1), comment('gone', 2), comment('drop', 3), comment('fail', 4)],
            sent: { done: { id: 7, body: 'Body done.', at: '' }, gone: { body: 'Body gone.', dropped: true, at: '' } },
            pending: false,
            choices: { drop: 'drop' },
            place: async (each): Promise<Placed> => ({ body: each.body, ends }),
            record: async () => undefined,
            closed: () => false
        });
        expect(fake.calls.filter((call) => call === 'createComment')).toHaveLength(1);
        expect(sent).toMatchObject({
            done: { id: 7 },
            gone: { dropped: true },
            drop: { dropped: true },
            fail: { error: 'Bitbucket said no' }
        });
    });

    it('stops part way when the session closes', async () => {
        const { repo, ends } = await fiveLines();
        const fake = fakeBitbucket();
        let open = true;
        const sent = await sendComments(repo.dir, fake, {
            pr: PR,
            comments: [comment('a', 1), comment('b', 2)],
            sent: {},
            pending: false,
            choices: {},
            place: async (each): Promise<Placed> => ({ body: each.body, ends }),
            record: async () => {
                open = false;
            },
            closed: () => !open
        });
        expect(sent).toBeUndefined();
        expect(fake.created).toHaveLength(1);
    });
});

describe("Review's head check", () => {
    it('is the same when the PR head is the commit the comments were placed on, and moved otherwise', async () => {
        const { repo, ends } = await fiveLines();
        // The moved head is fetched from origin, here the repo itself.
        await repo.run(['remote', 'add', 'origin', repo.dir]);
        const fake = fakeBitbucket({ source: { branch: 'main', commit: ends.head.slice(0, 12) } });
        expect(await commitCheck.check(repo.dir, ends.head, fake.pr)).toEqual({ state: 'same' });
        const next = await repo.commit({ 'src/retry.ts': 'one\n' }, 'next');
        const moved = fakeBitbucket({ source: { branch: 'main', commit: next.slice(0, 12) } });
        expect(await commitCheck.check(repo.dir, ends.head, moved.pr)).toEqual({ state: 'moved', head: next });
    });
});
