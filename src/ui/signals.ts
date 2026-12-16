import { useEffect, useMemo, useRef } from 'react';
import { describeAnchor } from '../shared/anchors';
import type { ThreadRecord } from '../shared/records';
import type { ActivityEntry } from '../shared/view';
import { useStatus } from './agentStatus';
import { plural } from './format';
import { isSeen, useSeen } from './seen';
import { deepEqual, useSelector } from './store';
import { useActions } from './ui';

/**
 * Signals for a user who is not looking at the spot that changed: the tab's title, the Comments tab's unread count,
 * and what the page's screen reader announcer says.
 */

/** The threads whose newest message is an agent reply this browser has not opened yet. */
export function useUnreadReplies(): string[] {
    const replies = useSelector(
        (view) =>
            Object.values(view.threads).flatMap((thread) => {
                const last = thread.messages.at(-1);
                return last?.author === 'agent' ? [{ id: thread.id, at: last.at }] : [];
            }),
        deepEqual
    );
    const seen = useSeen();
    return useMemo(
        () => replies.filter((reply) => !isSeen(seen, { ref: `thread:${reply.id}`, at: reply.at })).map((reply) => reply.id),
        [replies, seen]
    );
}

/**
 * The browser tab's title: "(2) add-x · Planroom" while two agent replies are unread, "Waiting for you · add-x ·
 * Planroom" while the agent waits on the user, so a background tab says when to come back.
 */
export function usePageTitle(): void {
    const changeId = useSelector((view) => view.changeId);
    const unread = useUnreadReplies().length;
    const { state } = useStatus();
    useEffect(() => {
        const base = `${changeId} · Planroom`;
        document.title = unread ? `(${unread}) ${base}` : state === 'live' ? `Waiting for you · ${base}` : base;
    }, [changeId, unread, state]);
}

/** Where a thread sits, for "Agent replied on Q-3". */
function placeOf(thread: ThreadRecord): string {
    if (thread.kind === 'message') return 'to your message';
    const target = thread.anchor?.target ?? '';
    if (target.startsWith('question:')) return `on ${target.slice(9)}`;
    return thread.anchor ? `to your comment on ${describeAnchor(thread.anchor, 40)}` : 'to your comment';
}

/** What changed between two looks at the page, in words for a screen reader, or undefined when nothing worth saying. */
export function describeChanges(
    before: { threads: Record<string, ThreadRecord>; activity: readonly ActivityEntry[] },
    after: { threads: Record<string, ThreadRecord>; activity: readonly ActivityEntry[] }
): string | undefined {
    const replies = Object.values(after.threads).filter((thread) => {
        const last = thread.messages.at(-1);
        return last?.author === 'agent' && before.threads[thread.id]?.messages.at(-1)?.id !== last.id;
    });
    const newest = before.activity.reduce((max, entry) => Math.max(max, entry.id), 0);
    // Your own actions and the agent's replies, said above, are not news.
    const changes = after.activity.filter(
        (entry) => entry.id > newest && entry.kind !== 'yours' && !entry.ref?.startsWith('thread:')
    ).length;
    const words = [
        ...replies.map((thread) => `Agent replied ${placeOf(thread)}.`),
        ...(changes ? [`${plural(changes, 'new change')}.`] : [])
    ];
    return words.length ? words.join(' ') : undefined;
}

/** Announce agent replies and new changes as they arrive, through the page's polite announcer. */
export function useAnnounceChanges(): void {
    const { announce } = useActions();
    const threads = useSelector((view) => view.threads);
    const activity = useSelector((view) => view.activity);
    const last = useRef({ threads, activity });
    useEffect(() => {
        const words = describeChanges(last.current, { threads, activity });
        last.current = { threads, activity };
        if (words) announce(words);
    }, [threads, activity, announce]);
}
