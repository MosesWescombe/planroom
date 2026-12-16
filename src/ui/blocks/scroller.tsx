import { type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react';
import { ZoomedContext } from '../components/ZoomView';

/** The smallest share of its natural size a picture is drawn at in the page; below it, the picture scrolls sideways. */
export const MIN_FIGURE_SCALE = 0.7;

/** Whether a sideways scroller hides more of its content before its start edge and past its end edge. */
export interface Overflow {
    start: boolean;
    end: boolean;
}

/** Which edges of a scroller hide content, from its scroll position and sizes, ignoring a pixel of rounding. */
export function overflowOf(scrollLeft: number, scrollWidth: number, clientWidth: number): Overflow {
    return { start: scrollLeft > 1, end: scrollLeft + clientWidth < scrollWidth - 1 };
}

/**
 * Draws a picture `width` pixels wide at its natural size or narrower, but never under `MIN_FIGURE_SCALE` of it, so
 * its text stays readable. Once the room is narrower than that, the picture scrolls sideways, its hidden edges fade,
 * and a hint points to full screen, where it zooms. Inside a zoom view it adds nothing.
 */
export function FigureScroll({ width, children }: { width: number; children: ReactNode }) {
    const zoomed = useContext(ZoomedContext);
    const ref = useRef<HTMLDivElement>(null);
    const [overflow, setOverflow] = useState<Overflow>({ start: false, end: false });

    useLayoutEffect(() => {
        const view = ref.current;
        if (zoomed || !view) return undefined;
        const update = () =>
            setOverflow((previous) => {
                const next = overflowOf(view.scrollLeft, view.scrollWidth, view.clientWidth);
                return next.start === previous.start && next.end === previous.end ? previous : next;
            });
        update();
        view.addEventListener('scroll', update, { passive: true });
        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
        observer?.observe(view);
        if (view.firstElementChild) observer?.observe(view.firstElementChild);
        return () => {
            view.removeEventListener('scroll', update);
            observer?.disconnect();
        };
    }, [zoomed]);

    if (zoomed) return children;
    const scrolls = overflow.start || overflow.end;
    return (
        <div className="figure-scroll-wrap">
            <div
                ref={ref}
                className={`figure-scroll${overflow.start ? ' fade-start' : ''}${overflow.end ? ' fade-end' : ''}`}
                // A scroller holds no control of its own, so it takes focus to scroll by keyboard.
                {...(scrolls && { tabIndex: 0, role: 'region', 'aria-label': 'Picture, scrolls sideways' })}
            >
                <div className="figure-scroll-inner" style={{ minWidth: Math.round(width * MIN_FIGURE_SCALE) }}>
                    {children}
                </div>
            </div>
            {scrolls && <p className="figure-scroll-hint">Scroll sideways, or open full screen to zoom</p>}
        </div>
    );
}
