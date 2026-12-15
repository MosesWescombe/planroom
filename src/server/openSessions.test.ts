import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { annotateRecord } from '../shared/annotate.js';
import { type ReviewTarget, reviewRecord, targetKey } from '../shared/review.js';
import { ANNOTATE_ROOT, ASK_ROOT, emptyState, planDir, REVIEW_ROOT, type SessionState } from '../shared/state.js';
import { tempRepo } from '../test/serverHelpers.js';
import { listOpenSessions } from './openSessions.js';

const PR: ReviewTarget = { kind: 'pr', host: 'bitbucket', workspace: 'acme', repo: 'api', number: 412 };

/** Write a session's state into `dir`, and a lock held by `pid` at `url` when given. */
async function session(dir: string, state: SessionState, lock?: { pid: number; url: string; startedAt: string }): Promise<void> {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'state.json'), JSON.stringify(state));
    if (lock) await writeFile(join(dir, 'lock'), JSON.stringify(lock));
}

/** A state of `kind` titled `title`, with the pull request a review or an annotation is of. */
function stateOf(kind: SessionState['kind'], id: string, title: string): SessionState {
    const base: SessionState = { ...emptyState(id, title, '2026-12-01T00:00:00.000Z'), kind };
    const record = { target: PR, title: `PR: ${title}` };
    if (kind === 'review')
        return {
            ...base,
            review: reviewRecord.parse({
                ...record,
                worktree: '/worktree',
                rounds: [{ n: 1, base: 'b', head: 'h', files: [], startedAt: 'x' }]
            })
        };
    if (kind === 'annotate')
        return {
            ...base,
            annotate: annotateRecord.parse({
                ...record,
                snapshots: [{ n: 1, commit: 'c', base: 'b', files: [], reason: 'started', at: 'x' }]
            })
        };
    return base;
}

describe('the pages other sessions have open', () => {
    it('lists every live one in the repo, of any kind, newest first, with the change a review or annotation is of', async () => {
        const repo = await tempRepo();
        const alive = process.ppid;
        await session(join(repo, REVIEW_ROOT, 'pr-412'), stateOf('review', 'pr-412', 'Cap retries'), {
            pid: alive,
            url: 'http://127.0.0.1:4000/review/',
            startedAt: '2026-12-02T00:00:00.000Z'
        });
        await session(join(repo, ANNOTATE_ROOT, 'pr-412'), stateOf('annotate', 'pr-412', 'Cap retries'), {
            pid: alive,
            url: 'http://127.0.0.1:4001/annotate/',
            startedAt: '2026-12-03T00:00:00.000Z'
        });
        await session(join(repo, ASK_ROOT, 'stale'), stateOf('ask', 'stale', 'Stale'), {
            pid: 2 ** 22 + 1,
            url: 'http://127.0.0.1:4002/dead/',
            startedAt: '2026-12-04T00:00:00.000Z'
        });
        await session(join(repo, ASK_ROOT, 'mine'), stateOf('ask', 'mine', 'Mine'), {
            pid: process.pid,
            url: 'http://127.0.0.1:4003/mine/',
            startedAt: '2026-12-04T00:00:00.000Z'
        });
        await session(join(repo, ASK_ROOT, 'idle'), stateOf('ask', 'idle', 'Idle'));
        await session(join(repo, planDir('openspec', 'add-x'), '.planroom'), emptyState('add-x', 'Add X', 'x'), {
            pid: alive,
            url: 'http://127.0.0.1:4004/plan/',
            startedAt: '2026-12-01T00:00:00.000Z'
        });

        const open = await listOpenSessions(repo);
        expect(open.map((each) => [each.kind, each.id, each.title, each.url])).toEqual([
            ['annotate', 'pr-412', 'PR: Cap retries', 'http://127.0.0.1:4001/annotate/'],
            ['review', 'pr-412', 'PR: Cap retries', 'http://127.0.0.1:4000/review/'],
            ['plan', 'add-x', 'Add X', 'http://127.0.0.1:4004/plan/']
        ]);
        expect(open[0]?.on).toBe(targetKey(PR));
        expect(open[1]?.on).toBe(open[0]?.on);
        expect(open[2]).not.toHaveProperty('on');
    });

    it('lists none in a repo with no Planroom folders', async () => {
        expect(await listOpenSessions(await tempRepo())).toEqual([]);
    });
});

describe('targetKey', () => {
    it('keys a pull request by its host, repo and number, and a branch by its name', () => {
        expect(targetKey(PR)).toBe('pr:bitbucket/acme//api/412');
        expect(targetKey({ kind: 'branch', branch: 'feature/x', base: 'main' })).toBe('branch:feature/x');
    });
});
