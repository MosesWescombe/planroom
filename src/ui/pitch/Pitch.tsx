import { useEffect, useRef, useState } from 'react';
import { type CardPart, LAYOUTS, type Layout, layoutBlocks, layoutFit, partAt } from '../../shared/pitch';
import { useStatus } from '../agentStatus';
import { cardPngUrl, fetchCard } from '../api';
import { openComposer, useComposition } from '../comments/composer';
import { Rail } from '../components/Rail';
import { AgentDots, ThreadDialog } from '../components/Thread';
import { useReadOnly } from '../readOnly';
import { deepEqual, useSelector } from '../store';
import { quietly, useActions, useBusy } from '../ui';

/** How each layout is named on its button. */
const LAYOUT_TITLES: Record<Layout, string> = {
    brief: 'Brief',
    beforeAfter: 'Before and after',
    scorecard: 'Scorecard',
    banner: 'Banner'
};

/** A pin on the card as the page shows it: its thread, its number and its spot. */
interface PinMark {
    id: string;
    n: number;
    x: number;
    y: number;
    resolved: boolean;
}

/** The card's pinned comments in the order they were made, numbered from 1 as the agent hears them. */
function usePins(): PinMark[] {
    return useSelector(
        (view) =>
            Object.values(view.threads)
                .filter((thread) => thread.kind === 'comment' && thread.anchor?.pin)
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
                .map((thread, index) => ({
                    id: thread.id,
                    n: index + 1,
                    x: thread.anchor?.pin?.x ?? 0,
                    y: thread.anchor?.pin?.y ?? 0,
                    resolved: thread.status === 'resolved'
                })),
        deepEqual
    );
}

/**
 * Whether the agent is redrawing the card for the user: set by a layout pick or a new pin, and shown while the agent
 * works on it. It clears when the agent stops working, so an agent that is away never leaves it on screen.
 */
function useRedrawing(): { redrawing: boolean; asked: () => void } {
    const pinCount = usePins().length;
    const { busy } = useStatus();
    const [waiting, setWaiting] = useState(false);
    // A pin added since the page opened is the user's: the agent hears about it and may redraw.
    const seenPins = useRef(pinCount);
    useEffect(() => {
        if (pinCount > seenPins.current) setWaiting(true);
        seenPins.current = pinCount;
    }, [pinCount]);
    // The agent took the change and finished with it.
    const wasBusy = useRef(busy);
    useEffect(() => {
        if (wasBusy.current && !busy) setWaiting(false);
        wasBusy.current = busy;
    }, [busy]);
    return { redrawing: waiting && busy, asked: () => setWaiting(true) };
}

/** A pin's thread in a dialog over the card, named by its number. */
function PinDialog({ pin, onClose }: { pin: PinMark | undefined; onClose: () => void }) {
    return pin ? <ThreadDialog id={pin.id} title={`Pin ${pin.n} on the card`} onClose={onClose} /> : null;
}

/** The marked parts of the card version on screen, fetched again whenever the card changes. */
function useCardParts(version: number | undefined): CardPart[] | undefined {
    const [drawing, setDrawing] = useState<{ version: number; parts: CardPart[] }>();
    useEffect(() => {
        if (version === undefined) return undefined;
        let live = true;
        fetchCard()
            .then((card) => live && setDrawing(card))
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [version]);
    return drawing && drawing.version === version ? drawing.parts : undefined;
}

/** A day kept as `YYYY-MM-DD`, written the way the card writes it: 14 Dec 2026. */
function dayWords(day: string): string {
    return new Date(`${day}T00:00:00`).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A fraction of the card, kept on the card. */
function onCard(value: number): number {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/**
 * The four layout buttons above the card. A layout the card fits redraws it, and says how many blocks it shows when it
 * leaves some out; one it cannot fill is greyed out, says what it needs, and offers Fill it, which asks the agent to
 * write the missing part.
 */
function LayoutButtons({ onPick }: { onPick: () => void }) {
    const card = useSelector((view) => view.pitch?.card);
    const version = useSelector((view) => view.pitch?.version);
    const readOnly = useReadOnly();
    const { send } = useActions();
    const [busy, track] = useBusy();
    // The layouts the agent was asked to fill, until the card next changes.
    const [asked, setAsked] = useState<{ version: number | undefined; layouts: Layout[] }>({ version, layouts: [] });
    if (!card) return null;
    const pending = asked.version === version ? asked.layouts : [];
    return (
        <div className="pitch-layouts" role="group" aria-label="Layouts">
            {LAYOUTS.map((layout) => {
                const fit = layoutFit(card, layout);
                const current = card.layout === layout;
                const shown = layoutBlocks(card, layout).length;
                return (
                    <div key={layout} className={`pitch-layout${fit.ok ? '' : ' is-unavailable'}`}>
                        <button
                            type="button"
                            className={`choice-chip${current ? ' is-pressed' : ''}`}
                            aria-pressed={current}
                            disabled={!fit.ok || readOnly || busy}
                            onClick={() => !current && quietly(track(send({ type: 'layout.pick', layout })).then(onPick))}
                        >
                            {LAYOUT_TITLES[layout]}
                        </button>
                        {fit.ok && shown < card.blocks.length && (
                            <span className="small muted">
                                Shows {shown} of {card.blocks.length} blocks
                            </span>
                        )}
                        {!fit.ok && (
                            <span className="pitch-needs small muted">
                                {fit.needs.charAt(0).toUpperCase() + fit.needs.slice(1)}
                                {!readOnly &&
                                    (pending.includes(layout) ? (
                                        <span className="pitch-asked"> · Asked the agent</span>
                                    ) : (
                                        <button
                                            type="button"
                                            className="button-text button-small"
                                            aria-label={`Fill it: ${LAYOUT_TITLES[layout]}`}
                                            disabled={busy}
                                            onClick={() =>
                                                quietly(
                                                    track(send({ type: 'layout.fill', layout })).then(() =>
                                                        setAsked({ version, layouts: [...pending, layout] })
                                                    )
                                                )
                                            }
                                        >
                                            Fill it
                                        </button>
                                    ))}
                            </span>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

/**
 * The card as the PNG Copy and Download file, with its numbered pins. A click on it drops the next pin and opens the
 * comment box, naming the part under the pin when the drawing marks one there. A pin opens its thread in a dialog.
 * While the agent works on a change the user asked for, the card says the agent is redrawing it.
 */
function CardPreview({ redrawing }: { redrawing: boolean }) {
    const version = useSelector((view) => view.pitch?.version);
    const title = useSelector((view) => view.pitch?.card.title ?? '');
    const pins = usePins();
    const parts = useCardParts(version);
    const composition = useComposition();
    const readOnly = useReadOnly();
    const [open, setOpen] = useState<PinMark>();
    if (version === undefined) return <p className="muted">The agent is drafting the card. It appears here.</p>;
    const dropping = composition?.anchor.target === 'card' ? composition.anchor.pin : undefined;
    const drop = (event: React.MouseEvent<HTMLImageElement>) => {
        if (readOnly) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const pin = {
            x: onCard((event.clientX - rect.left) / rect.width),
            y: onCard((event.clientY - rect.top) / rect.height)
        };
        const part = parts && partAt(parts, pin);
        openComposer({
            anchor: { target: 'card', pin },
            intent: 'question',
            label: `Pin ${pins.length + 1} on ${part?.label ?? 'the card'}`,
            at: { top: event.clientY, left: event.clientX, bottom: event.clientY }
        });
    };
    return (
        <div className="pitch-frame" data-anchor-target="card" aria-busy={redrawing || undefined}>
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: a pin needs a spot on the picture; the side panel's comment box is the keyboard way to comment. */}
            <img
                className={`pitch-card${readOnly ? '' : ' is-pinnable'}`}
                src={cardPngUrl(version)}
                alt={`The pitch card: ${title}`}
                onClick={drop}
            />
            {pins.map((pin) => (
                <button
                    key={pin.id}
                    type="button"
                    className={`pin pitch-pin${pin.resolved ? ' is-resolved' : ''}`}
                    style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
                    aria-label={`Pin ${pin.n}: open its comment`}
                    aria-haspopup="dialog"
                    onClick={() => setOpen(pin)}
                >
                    {pin.n}
                </button>
            ))}
            {dropping && (
                <span className="pin pitch-pin is-dropping" style={{ left: `${dropping.x * 100}%`, top: `${dropping.y * 100}%` }}>
                    {pins.length + 1}
                </span>
            )}
            {redrawing && (
                <div className="pitch-redrawing" role="status">
                    <AgentDots />
                    Agent is redrawing…
                </div>
            )}
            <PinDialog pin={open} onClose={() => setOpen(undefined)} />
        </div>
    );
}

/**
 * Copy and Download. Copy puts the PNG on the clipboard and Download saves it; either also files the card in
 * ~/Planroom, replacing an earlier export. The pitch stays open for more changes.
 */
function ExportButtons() {
    const version = useSelector((view) => view.pitch?.version);
    const pitchId = useSelector((view) => view.changeId);
    const filedOn = useSelector((view) => view.filedOn);
    const readOnly = useReadOnly();
    const { send, notify } = useActions();
    const [busy, track] = useBusy();
    const [done, setDone] = useState<string>();
    if (version === undefined) return null;
    const url = cardPngUrl(version);
    const copy = () => {
        // The clipboard takes the picture only inside the click, so the item is made now and filled as the PNG arrives.
        const png = fetch(url).then((response) => {
            if (!response.ok) throw new Error(`The card could not be drawn (${response.status})`);
            return response.blob();
        });
        const copied =
            typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write
                ? Promise.reject(new Error('This browser cannot copy pictures'))
                : navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        // Filed only once the clipboard holds the card, so the activity never says it was copied when it was not.
        quietly(
            track(
                copied.then(
                    () => send({ type: 'card.export', how: 'copy' }).then(() => setDone('Copied. Paste it into the ticket.')),
                    () => notify('The browser would not copy the card: use Download instead.')
                )
            )
        );
    };
    return (
        <div className="pitch-export">
            <div className="row">
                <button type="button" className="button-primary" disabled={busy || readOnly} onClick={copy}>
                    Copy
                </button>
                <a
                    className={`button-secondary${readOnly ? ' is-disabled' : ''}`}
                    href={url}
                    download={`${pitchId}.png`}
                    aria-disabled={readOnly || undefined}
                    onClick={(event) => {
                        if (readOnly) {
                            event.preventDefault();
                            return;
                        }
                        quietly(track(send({ type: 'card.export', how: 'download' })).then(() => setDone('Downloaded.')));
                    }}
                >
                    Download
                </a>
            </div>
            <p className="small muted" role="status">
                {done ? `${done} ` : ''}
                {filedOn
                    ? `Filed in ~/Planroom on ${dayWords(filedOn)}. Copy or Download again to replace it.`
                    : 'Copy or Download also files the card in ~/Planroom.'}
            </p>
        </div>
    );
}

/** The rail's list of pins: each one's number and comment, opening its thread in a dialog. */
function PinList() {
    const pins = usePins();
    const texts = useSelector(
        (view) => Object.fromEntries(pins.map((pin) => [pin.id, view.threads[pin.id]?.messages[0]?.text ?? ''])),
        deepEqual
    );
    const [open, setOpen] = useState<PinMark>();
    return (
        <nav className="pitch-pins" aria-label="Pins">
            <div className="eyebrow">PINS</div>
            {pins.length === 0 ? (
                <p className="small muted">Click the card to drop a pin and comment on that spot.</p>
            ) : (
                <ol className="pin-list">
                    {pins.map((pin) => (
                        <li key={pin.id} className={pin.resolved ? 'muted' : undefined}>
                            <button type="button" className="button-text" aria-haspopup="dialog" onClick={() => setOpen(pin)}>
                                {texts[pin.id] || 'A pasted picture'}
                            </button>
                        </li>
                    ))}
                </ol>
            )}
            <PinDialog pin={open} onClose={() => setOpen(undefined)} />
        </nav>
    );
}

/**
 * A pitch: one card, drafted with the agent. The layout buttons above it, the card with its pins, and Copy and
 * Download under it. The card is a picture, so it stays light in dark mode, as it will in the ticket.
 */
export function Pitch() {
    const title = useSelector((view) => view.title);
    const { redrawing, asked } = useRedrawing();
    return (
        <>
            <Rail>
                <PinList />
            </Rail>
            <main className="main" id="main">
                <div className="main-inner pitch-main">
                    <header className="page-head">
                        <div className="eyebrow">PITCH CARD</div>
                        <h1>{title}</h1>
                        <p className="lede">
                            Click the card to pin a comment for the agent. Try another layout, then copy or download the card for
                            the ticket.
                        </p>
                    </header>
                    <LayoutButtons onPick={asked} />
                    <CardPreview redrawing={redrawing} />
                    <ExportButtons />
                </div>
            </main>
        </>
    );
}
