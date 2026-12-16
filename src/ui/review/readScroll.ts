import { useEffect, useRef } from 'react';

/**
 * Where the reader was on each read-through page, so switching to another tab and back puts them where they left it.
 * A place is the piece at the top of the view and how far into it, not a bare scroll offset: read pieces fold as they
 * leave the screen and code loads a moment after the page opens, so an offset alone would land somewhere else.
 */
export interface ReadPlace {
    /** The id of the piece's element at the top of the view, or none above the first piece. */
    element?: string;
    /** How far the top of the view is below that element's top, or from the top of the page without one. */
    offset: number;
}

/** Each page's place by `<round>:<page>`, for this page load. */
const places = new Map<string, ReadPlace>();

/** Forget every page's place, as a new page load does: for tests, which share one module. */
export function forgetPlaces(): void {
    places.clear();
}

/** How long a restore keeps placing the view while the page fills in, unless the reader moves first. */
const RESTORE_MS = 3000;

/** `element`'s top in what `main` scrolls. */
function topIn(main: HTMLElement, element: HTMLElement): number {
    return element.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
}

/** The reader's place in `main`: the first piece reaching below the top of the view, and how far into it they are. */
export function placeIn(main: HTMLElement): ReadPlace {
    const view = main.getBoundingClientRect().top;
    const piece = [...main.querySelectorAll<HTMLElement>('article.piece[id]')].find(
        (element) => element.getBoundingClientRect().bottom > view
    );
    if (!piece) return { offset: main.scrollTop };
    return { element: piece.id, offset: view - piece.getBoundingClientRect().top };
}

/** The scroll that puts `place` back at the top of the view in `main`, or undefined while its piece is not there yet. */
export function scrollFor(main: HTMLElement, place: ReadPlace): number | undefined {
    if (!place.element) return place.offset;
    const element = main.querySelector<HTMLElement>(`#${CSS.escape(place.element)}`);
    return element ? topIn(main, element) + place.offset : undefined;
}

/**
 * Keep the reader's place on the read-through page `key` in the element `#main`, and on mounting, as the tab opens
 * again, put the view back there. The restore follows the page as it fills in until the reader scrolls, presses a key
 * or clicks, or for a few seconds.
 */
export function useKeptScroll(key: string | undefined): void {
    const latest = useRef(key);
    latest.current = key;
    useEffect(() => {
        const main = document.getElementById('main');
        if (!main) return undefined;
        let frame = 0;
        const save = () => {
            window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(() => {
                if (latest.current) places.set(latest.current, placeIn(main));
            });
        };
        // Put the view back, then again each time the page grows under it, until the reader takes over.
        const saved = latest.current ? places.get(latest.current) : undefined;
        let restoring = Boolean(saved);
        const restore = () => {
            if (!restoring || !saved) return;
            const top = scrollFor(main, saved);
            if (top !== undefined && Math.abs(main.scrollTop - top) > 1) main.scrollTop = top;
        };
        const stop = () => {
            restoring = false;
        };
        const timer = window.setTimeout(stop, RESTORE_MS);
        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(restore);
        const inner = main.firstElementChild;
        if (inner) observer?.observe(inner);
        restore();
        main.addEventListener('scroll', save, { passive: true });
        for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) main.addEventListener(type, stop, { passive: true });
        window.addEventListener('keydown', stop);
        return () => {
            window.clearTimeout(timer);
            window.cancelAnimationFrame(frame);
            observer?.disconnect();
            main.removeEventListener('scroll', save);
            for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown']) main.removeEventListener(type, stop);
            window.removeEventListener('keydown', stop);
        };
    }, []);
}
