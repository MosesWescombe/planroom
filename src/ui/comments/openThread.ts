/**
 * The comment thread whose dialog is open over the page, if any, so the highlighter can mark its passage apart from the
 * other comments. A thread dialog writes it while it shows; the highlighter reads it.
 */

let openId: string | undefined;
const listeners = new Set<() => void>();

/** The id of the thread whose dialog is open, or undefined when none is. */
export function openThreadId(): string | undefined {
    return openId;
}

/** Record that the dialog of thread `id` is open. Returns the function that records it closed again. */
export function showOpenThread(id: string): () => void {
    setOpenId(id);
    // Only clear it if no other dialog has taken its place since.
    return () => {
        if (openId === id) setOpenId(undefined);
    };
}

/** Listen for the open thread changing. Returns the unsubscribe. */
export function subscribeOpenThread(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Set the open thread, notifying listeners when it changed. */
function setOpenId(next: string | undefined): void {
    if (next === openId) return;
    openId = next;
    for (const listener of listeners) listener();
}
