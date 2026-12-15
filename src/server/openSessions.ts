import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import sortBy from 'lodash/sortBy.js';
import { targetKey } from '../shared/review.js';
import { ANNOTATE_ROOT, ASK_ROOT, PITCH_ROOT, parseStateFile, REVIEW_ROOT, type SessionKind } from '../shared/state.js';
import type { OpenSession } from '../shared/view.js';
import { liveHolder } from './lock.js';
import { listPlans } from './plans.js';
import { planroomDir } from './store.js';

/** Where each kind but a plan keeps its sessions, one folder each; plans live in their change folders instead. */
const SESSION_ROOTS: readonly [Exclude<SessionKind, 'plan'>, string][] = [
    ['ask', ASK_ROOT],
    ['review', REVIEW_ROOT],
    ['annotate', ANNOTATE_ROOT],
    ['pitch', PITCH_ROOT]
];

/** The session in `dir` when another running process holds it with its page up, or undefined. */
async function readOpen(kind: Exclude<SessionKind, 'plan'>, dir: string, id: string): Promise<OpenSession | undefined> {
    const holder = await liveHolder(join(dir, 'lock'));
    // A holder still starting has no URL yet.
    if (!holder?.url.startsWith('http')) return undefined;
    try {
        const file = join(dir, 'state.json');
        const state = parseStateFile(await fs.readFile(file, 'utf8'), file);
        const target = state.review?.target ?? state.annotate?.target;
        return {
            kind,
            id,
            title: state.review?.title ?? state.annotate?.title ?? state.pitch?.card.title ?? state.title,
            url: holder.url,
            ...(target ? { on: targetKey(target) } : {}),
            startedAt: holder.startedAt
        };
    } catch {
        return undefined;
    }
}

/**
 * Every page in `repoRoot` that another Claude session has open now, of any kind, most recently opened first. This
 * process's own sessions are left out: the page asking is one of them. `plansRoot` is the repo's Markdown plans folder.
 */
export async function listOpenSessions(repoRoot: string, plansRoot?: string): Promise<OpenSession[]> {
    const [plans, others] = await Promise.all([
        listPlans(repoRoot, plansRoot),
        Promise.all(
            SESSION_ROOTS.map(async ([kind, root]) => {
                const entries = await fs.readdir(join(repoRoot, root), { withFileTypes: true }).catch(() => []);
                return Promise.all(
                    entries
                        .filter((entry) => entry.isDirectory())
                        .map((entry) => readOpen(kind, join(repoRoot, root, entry.name), entry.name))
                );
            })
        )
    ]);
    const openPlans = await Promise.all(
        plans.map(async (plan): Promise<OpenSession | undefined> => {
            if (!plan.liveUrl) return undefined;
            // The list has the holder's page; its lock also says when that session opened the plan.
            const holder = await liveHolder(join(planroomDir(repoRoot, plan.format, plan.changeId, plan.plansRoot), 'lock'));
            return {
                kind: 'plan',
                id: plan.changeId,
                title: plan.title,
                url: plan.liveUrl,
                startedAt: holder?.startedAt ?? plan.updatedAt
            };
        })
    );
    const open = [...openPlans, ...others.flat()].filter((session): session is OpenSession => session !== undefined);
    return sortBy(open, (session) => session.startedAt).reverse();
}
