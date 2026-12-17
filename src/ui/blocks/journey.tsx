import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JourneyConfig } from '../../shared/blocks';
import type { BlockProps } from './Block';

type JourneyStep = JourneyConfig['steps'][number];

/** One arrow between two steps: a `next`, or a choice with the button pressed for it. */
export interface JourneyEdge {
    from: string;
    to: string;
    press?: string;
    /** Whether a stacked journey must name the step it comes from: it is not the only step of the column before. */
    namesSource: boolean;
}

/** Where a journey's steps sit: step ids by column, each step's column and number, and the arrows between them. */
export interface JourneyLayout {
    columns: string[][];
    column: ReadonlyMap<string, number>;
    numbers: ReadonlyMap<string, string>;
    edges: JourneyEdge[];
}

/**
 * Place a journey's steps in columns by how far they are from the start: a step nothing leads to sits in the first
 * column, and every other step in the column after its furthest parent, so a choice splits into a stack in the next
 * column. Steps keep their config order inside a column. A step's number is its column, with a letter when the
 * column holds more than one step: 1, 2, 3a, 3b.
 */
export function layoutJourney(steps: readonly JourneyStep[]): JourneyLayout {
    const links = steps.flatMap((step) =>
        step.next === undefined
            ? (step.choices ?? []).map((choice) => ({ from: step.id, to: choice.to, press: choice.press }))
            : [{ from: step.id, to: step.next }]
    );
    const column = new Map<string, number>();
    // The schema refuses loops, so this walk back through the parents always ends.
    const columnOf = (id: string): number => {
        const known = column.get(id);
        if (known !== undefined) return known;
        const parents = links.filter((link) => link.to === id).map((link) => columnOf(link.from));
        const at = parents.length === 0 ? 0 : Math.max(...parents) + 1;
        column.set(id, at);
        return at;
    };
    const columns: string[][] = [];
    for (const step of steps) {
        const at = columnOf(step.id);
        columns[at] = [...(columns[at] ?? []), step.id];
    }
    const numbers = new Map(
        columns.flatMap((ids, at) =>
            ids.map((id, index) => [id, `${at + 1}${ids.length > 1 ? String.fromCharCode(97 + index) : ''}`] as const)
        )
    );
    const edges = links.map((link) => {
        const from = columnOf(link.from);
        return { ...link, namesSource: from !== columnOf(link.to) - 1 || (columns[from]?.length ?? 0) > 1 };
    });
    return { columns, column, numbers, edges };
}

/** The narrowest and widest a column is drawn, and the gap between columns, which matches the Journey styles in app.css. */
const COLUMN_MIN = 150;
const COLUMN_MAX = 300;
const GAP = 40;
/** How far below the columns it skips an arrow that skips columns runs, and the length of an arrowhead. */
const LANE = 14;
const HEAD = 7;

/** The width of `ref`'s element, kept current, or undefined while it is not laid out (such as in a closed fold). */
function useWidth(ref: RefObject<HTMLElement | null>): number | undefined {
    const [width, setWidth] = useState<number>();
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return undefined;
        const update = () => setWidth(element.clientWidth || undefined);
        update();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return width;
}

/** The elements the arrows are measured from: the frame they are drawn in, each column, step, screen and choice label. */
interface Anchors {
    root: RefObject<HTMLDivElement | null>;
    columns: Map<number, HTMLElement>;
    steps: Map<string, HTMLElement>;
    screens: Map<string, HTMLElement>;
    /** The choice label each choice's arrow ends at, by the edge's index. */
    vias: Map<number, HTMLElement>;
}

/** An arrow's line and head, as SVG path data. */
interface Arrow {
    line: string;
    head: string;
}

/**
 * Measure the arrows from the page: each runs from its step's screen to the next screen, or to the choice label above
 * it, and one that skips a column runs under the columns between. Redrawn whenever a step or the frame changes size.
 */
function useArrows(anchors: Anchors, layout: JourneyLayout, active: boolean): Arrow[] {
    const [arrows, setArrows] = useState<Arrow[]>([]);
    useLayoutEffect(() => {
        const root = anchors.root.current;
        if (!active || !root) {
            setArrows([]);
            return undefined;
        }
        const measure = () => {
            const frame = root.getBoundingClientRect();
            // A zoom scales the frame; measure in its own pixels.
            const scale = root.offsetWidth ? frame.width / root.offsetWidth : 1;
            const box = (element: HTMLElement | undefined) => {
                const rect = element?.getBoundingClientRect();
                return (
                    rect && {
                        left: (rect.left - frame.left) / scale,
                        right: (rect.right - frame.left) / scale,
                        middle: ((rect.top + rect.bottom) / 2 - frame.top) / scale,
                        bottom: (rect.bottom - frame.top) / scale
                    }
                );
            };
            const next = layout.edges.flatMap((edge, index): Arrow[] => {
                const from = box(anchors.screens.get(edge.from));
                const to = box(edge.press === undefined ? anchors.screens.get(edge.to) : anchors.vias.get(index));
                if (!from || !to) return [];
                const [x1, y1, x2, y2] = [from.right, from.middle, to.left - HEAD, to.middle];
                const start = layout.column.get(edge.from) ?? 0;
                const end = layout.column.get(edge.to) ?? 0;
                const head = `M${x2} ${y2 - 4}L${to.left} ${y2}L${x2} ${y2 + 4}Z`;
                if (end - start <= 1) {
                    const bend = Math.max(16, (x2 - x1) / 2);
                    return [{ line: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`, head }];
                }
                const between = Array.from({ length: end - start - 1 }, (_, at) => box(anchors.columns.get(start + at + 1)));
                const lane = Math.max(y1, y2, ...between.map((column) => column?.bottom ?? 0)) + LANE;
                const [out, back] = [x1 + GAP / 2, x2 - GAP / 2 + HEAD];
                return [
                    {
                        line: `M${x1} ${y1}C${out} ${y1} ${out} ${lane} ${out + LANE} ${lane}L${back - LANE} ${lane}C${back} ${lane} ${back} ${y2} ${x2} ${y2}`,
                        head
                    }
                ];
            });
            setArrows((previous) =>
                previous.length === next.length && previous.every((arrow, at) => arrow.line === next[at]?.line) ? previous : next
            );
        };
        measure();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(root);
        for (const step of anchors.steps.values()) observer.observe(step);
        return () => observer.disconnect();
    }, [anchors, layout, active]);
    return arrows;
}

/** A callback ref that keeps `element` in `map` under `key` while it is mounted. */
function keep<K>(map: Map<K, HTMLElement>, key: K) {
    return (element: HTMLElement | null) => {
        if (element) map.set(key, element);
        else map.delete(key);
    };
}

/** A screen's buttons, the pressed one outlined and announced. */
function Buttons({ buttons, press }: { buttons: string[]; press?: string }) {
    if (buttons.length === 0) return null;
    return (
        <ul className="journey-buttons" aria-label="Buttons">
            {buttons.map((button) => (
                <li key={button} className={`journey-button${button === press ? ' is-pressed' : ''}`}>
                    {button}
                    {button === press && <span className="visually-hidden"> (pressed)</span>}
                </li>
            ))}
        </ul>
    );
}

/** A step's wireframe: a window bar, then its toast, heading, lines, and its dialog or buttons. */
function Screen({ screen }: { screen: JourneyStep['screen'] }) {
    return (
        <>
            <div className="journey-screen-bar" aria-hidden="true">
                <i />
                <i />
                <i />
            </div>
            <div className="journey-screen-body">
                {screen.toast && (
                    <p className="journey-toast">
                        <span aria-hidden="true">✓</span>
                        <span className="visually-hidden">Message: </span>
                        {screen.toast}
                    </p>
                )}
                {screen.heading && <p className="journey-heading">{screen.heading}</p>}
                {screen.lines.map((line, at) => (
                    <p key={`${at}-${line}`} className="journey-line">
                        {line}
                    </p>
                ))}
                {screen.dialog ? (
                    <div className="journey-dialog">
                        <p className="journey-dialog-title">
                            <span className="visually-hidden">Dialog: </span>
                            {screen.dialog.title}
                        </p>
                        {screen.dialog.lines.length > 0 && (
                            <ul className="journey-dialog-lines">
                                {screen.dialog.lines.map((line, at) => (
                                    <li key={`${at}-${line}`}>{line}</li>
                                ))}
                            </ul>
                        )}
                        <Buttons buttons={screen.buttons} press={screen.press} />
                    </div>
                ) : (
                    <Buttons buttons={screen.buttons} press={screen.press} />
                )}
            </div>
        </>
    );
}

/** Where a step goes, in words for a screen reader, since the arrows are drawn only. */
function whereNext(step: JourneyStep, layout: JourneyLayout, titles: ReadonlyMap<string, string>): string | undefined {
    const name = (id: string) => `step ${layout.numbers.get(id)}, ${titles.get(id)}`;
    if (step.next !== undefined) return `Then ${name(step.next)}.`;
    if (!step.choices?.length) return undefined;
    return step.choices.map((choice) => `Pressing ${choice.press} goes to ${name(choice.to)}.`).join(' ');
}

/**
 * `journey`: what a person sees and clicks, screen by screen. Each step is a small wireframe under its number and
 * title, in columns by how far it is from the start, with arrows from each step to the next; a choice's arrows end at
 * the label of the button pressed. A block too narrow for the columns stacks them, each branch keeping its label above
 * it, so a journey never scrolls sideways.
 */
export function JourneyBlock({ config }: BlockProps<'journey'>) {
    const layout = useMemo(() => layoutJourney(config.steps), [config.steps]);
    const byId = new Map(config.steps.map((step) => [step.id, step]));
    const titles = new Map(config.steps.map((step) => [step.id, step.title]));
    const frame = useRef<HTMLDivElement>(null);
    const root = useRef<HTMLDivElement>(null);
    const width = useWidth(frame);
    // Columns that would be drawn narrower than they can be read stack top to bottom instead of scrolling sideways.
    const count = layout.columns.length;
    const stacked = width !== undefined && width < count * COLUMN_MIN + (count - 1) * GAP;
    const anchors = useMemo<Anchors>(
        () => ({ root, columns: new Map(), steps: new Map(), screens: new Map(), vias: new Map() }),
        []
    );
    const arrows = useArrows(anchors, layout, !stacked);
    const skips = layout.edges.some((edge) => (layout.column.get(edge.to) ?? 0) - (layout.column.get(edge.from) ?? 0) > 1);

    return (
        <div ref={frame} className="journey-block">
            <div
                ref={root}
                className={`journey${stacked ? ' is-stacked' : ''}${skips ? ' has-lane' : ''}`}
                style={stacked ? undefined : { gridTemplateColumns: `repeat(${count}, minmax(0, ${COLUMN_MAX}px))` }}
                role="group"
                aria-label={`Journey of ${config.steps.length} steps`}
            >
                {!stacked && (
                    <svg className="journey-arrows" aria-hidden="true">
                        {arrows.map((arrow) => (
                            <g key={arrow.line}>
                                <path className="journey-arrow" d={arrow.line} />
                                <path className="journey-arrow-head" d={arrow.head} />
                            </g>
                        ))}
                    </svg>
                )}
                {layout.columns.map((ids, at) => (
                    <ol
                        key={ids.join(' ')}
                        ref={keep(anchors.columns, at)}
                        className={`journey-column${ids.length > 1 ? ' is-split' : ''}`}
                    >
                        {ids.map((id) => {
                            const step = byId.get(id);
                            if (!step) return null;
                            const incoming = layout.edges.flatMap((edge, index) => (edge.to === id ? [{ edge, index }] : []));
                            // Side by side, the arrows show where a step comes from; stacked, a label names it.
                            const shown = incoming.filter(
                                ({ edge }) => edge.press !== undefined || (stacked && edge.namesSource)
                            );
                            const after = whereNext(step, layout, titles);
                            return (
                                <li key={id} ref={keep(anchors.steps, id)} className="journey-step">
                                    {shown.length > 0 && (
                                        <div className="journey-vias" aria-hidden="true">
                                            {shown.map(({ edge, index }) => (
                                                <span key={index} ref={keep(anchors.vias, index)} className="journey-via">
                                                    {stacked && edge.namesSource && (
                                                        <span className="journey-via-from">
                                                            From {layout.numbers.get(edge.from)}
                                                        </span>
                                                    )}
                                                    {edge.press !== undefined && (
                                                        <span className="journey-via-press">{edge.press}</span>
                                                    )}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    <p className="journey-title">
                                        <span className="journey-number">{layout.numbers.get(id)}</span>
                                        <span>{step.title}</span>
                                    </p>
                                    <div ref={keep(anchors.screens, id)} className="journey-screen">
                                        <Screen screen={step.screen} />
                                    </div>
                                    {after && <p className="visually-hidden">{after}</p>}
                                </li>
                            );
                        })}
                    </ol>
                ))}
            </div>
        </div>
    );
}
