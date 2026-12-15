/** @jsxRuntime automatic */
/** @jsxImportSource satori/jsx */
import type { JSXNode } from 'satori/jsx';
import type { Layout, PitchCard, PitchKind } from '../../shared/pitch.js';
import { cardCss } from './styles.js';

// Satori draws this JSX once into a card picture. It has no reconciler and its JSX types have no `key`, so biome.json
// turns useJsxKeyInIterable off for src/server/pitch.

/** What a card is drawn with besides the card itself: its id, shown in the footer, and the date it was drafted. */
export interface CardMeta {
    /** The pitch id, such as `split-app-css`. */
    id: string;
    /** The day the card was first drafted, `YYYY-MM-DD`. */
    date: string;
}

/** The props every layout drawing takes. */
export interface LayoutProps {
    card: PitchCard;
    meta: CardMeta;
}

type Level = PitchCard['assessment']['impact']['level'];
type Rated = 'impact' | 'effort' | 'risk';
type AskType = PitchCard['ask']['type'];

/** How many of the three pips a level fills. */
const PIPS: Record<Level, number> = { low: 1, medium: 2, high: 3 };

/** A level in words, per rating: effort reads as a size. `short` is for the banner's one-line strip. */
const LEVEL_WORDS: Record<Rated, Record<Level, { long: string; short: string }>> = {
    impact: {
        low: { long: 'Low', short: 'Low' },
        medium: { long: 'Medium', short: 'Med' },
        high: { long: 'High', short: 'High' }
    },
    effort: {
        low: { long: 'Small', short: 'Small' },
        medium: { long: 'Medium', short: 'Med' },
        high: { long: 'Large', short: 'Large' }
    },
    risk: {
        low: { long: 'Low', short: 'Low' },
        medium: { long: 'Medium', short: 'Med' },
        high: { long: 'High', short: 'High' }
    }
};

/**
 * The words around the ask, per ask type: `label` heads it on the brief, `tag` on the one-line strips, and the
 * scorecard's decision panel asks `question` and heads the ask with `next`.
 */
export const ASK_WORDS: Record<AskType, { label: string; tag: string; question: string; next: string; answers: string }> = {
    spike: {
        label: 'Decision needed',
        tag: 'Spike',
        question: 'Worth investigating?',
        next: 'Next step if yes',
        answers: 'The spike answers'
    },
    yesno: { label: 'Decision needed', tag: 'Decide', question: 'Go ahead?', next: 'If yes', answers: 'Still unknown' },
    choose: { label: 'Choose one', tag: 'Choose', question: 'Which way?', next: 'Decide', answers: 'Still unknown' },
    fyi: { label: 'For your information', tag: 'FYI', question: 'No decision yet', next: 'For now', answers: 'Still unknown' }
};

/** The name each kind shows on its chip. */
const KIND_NAMES: Record<PitchKind, string> = {
    feature: 'Feature',
    refactor: 'Refactor',
    tooling: 'Tooling',
    fix: 'Fix',
    process: 'Process'
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-14` as `14 Dec 2026`, the way the card's footer writes dates. */
export function cardDate(isoDate: string): string {
    const [year, month, day] = isoDate.split('-').map(Number);
    return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

/**
 * Marks an element as a part of the card, so a pin dropped on it can be named. The id is the card field it draws,
 * such as `ask` or `blocks[1]`.
 */
export function part(id: string): { 'data-part': string } {
    return { 'data-part': id };
}

/** The words for a part in a pin's comment, such as "the ask" or "block 2 (stats)". */
export function partLabel(id: string, card: Pick<PitchCard, 'blocks'>): string {
    const block = /^blocks\[(\d+)\]$/.exec(id);
    if (block) {
        const index = Number(block[1]);
        return `block ${index + 1} (${card.blocks[index]?.type ?? 'unknown'})`;
    }
    const names: Record<string, string> = {
        kind: 'the kind',
        where: 'where it lives',
        title: 'the title',
        pitch: 'the pitch',
        evidence: 'the evidence',
        'assessment.impact': 'the impact rating',
        'assessment.effort': 'the effort rating',
        'assessment.risk': 'the risk rating',
        'assessment.reversible': 'whether it can be undone',
        ask: 'the ask',
        foot: 'the footer'
    };
    return names[id] ?? id;
}

/** The root every layout draws in: the layout's stylesheet, then the card. */
export function Page({ layout, children }: { layout: Layout; children: JSXNode }) {
    return (
        <div className="root">
            <style>{cardCss(layout)}</style>
            {children}
        </div>
    );
}

/** Planroom's logo mark. */
export function Logo({ className }: { className?: string }) {
    return (
        <svg aria-hidden="true" className={className} viewBox="0 0 24 24" width="18" height="18">
            <rect width="24" height="24" rx="6" fill="#1D1C1A" />
            <path d="M6 8h12M6 12h8" stroke="#F6F4EE" strokeWidth="2" strokeLinecap="round" />
            <path d="M6 16h5" stroke="#E0A56F" strokeWidth="2" strokeLinecap="round" />
        </svg>
    );
}

/** Each kind's icon, from the block sheet. */
function KindIcon({ kind }: { kind: PitchKind }) {
    const line = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
    switch (kind) {
        case 'feature':
            return (
                <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14">
                    <path fill="currentColor" d="M8 1.5l1.7 4.8 4.8 1.7-4.8 1.7L8 14.5l-1.7-4.8L1.5 8l4.8-1.7z" />
                </svg>
            );
        case 'refactor':
            return (
                <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" {...line} strokeWidth="1.7">
                    <path d="M13 6.5A5 5 0 0 0 4 4.2L2.8 5.5" />
                    <path d="M2.8 2.5v3h3" />
                    <path d="M3 9.5a5 5 0 0 0 9 2.3l1.2-1.3" />
                    <path d="M13.2 13.5v-3h-3" />
                </svg>
            );
        case 'tooling':
            return (
                <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" {...line} strokeWidth="1.6">
                    <path d="M10.2 2.3a3.5 3.5 0 0 0-4.3 4.6L2.3 10.5a1.4 1.4 0 0 0 2 2l3.6-3.6a3.5 3.5 0 0 0 4.6-4.3l-2 2-1.8-.4-.4-1.8z" />
                </svg>
            );
        case 'fix':
            return (
                <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" {...line} strokeWidth="1.7">
                    <circle cx="8" cy="9" r="4" />
                    <path d="M8 5V3M5.2 6.2 3.5 4.5M10.8 6.2l1.7-1.7M4 9H2M14 9h-2" />
                </svg>
            );
        case 'process':
            return (
                <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" {...line} strokeWidth="1.6">
                    <circle cx="3.5" cy="8" r="1.8" />
                    <circle cx="12.5" cy="4" r="1.8" />
                    <circle cx="12.5" cy="12" r="1.8" />
                    <path d="M5.2 7.2l5.6-2.5M5.2 8.8l5.6 2.5" />
                </svg>
            );
    }
}

/** The kind chip: icon and name on the kind's colour. */
export function KindChip({ kind }: { kind: PitchKind }) {
    return (
        <span className="kind" {...part('kind')}>
            <KindIcon kind={kind} />
            {KIND_NAMES[kind]}
        </span>
    );
}

/** Where the change lives, such as `planroom · src/ui`, when the card says. */
export function Where({ where }: { where: string | undefined }) {
    return where ? (
        <span className="meta" {...part('where')}>
            {where}
        </span>
    ) : null;
}

/** Three pips, filled to a rating's level. */
export function Pips({ rated, level }: { rated: Rated; level: Level }) {
    const on = PIPS[level];
    return (
        <span className={`pips ${rated}`}>
            {[1, 2, 3].map((pip) => (
                <span className={pip <= on ? 'pip on' : 'pip'} />
            ))}
        </span>
    );
}

/** A level in words for one rating. */
export function levelWords(rated: Rated, level: Level, short = false): string {
    const words = LEVEL_WORDS[rated][level];
    return short ? words.short : words.long;
}

/** A tick in a disc for "can be undone", or a cross when it cannot. */
export function Tick({ yes }: { yes: boolean }) {
    return (
        <span className={yes ? 'yes' : 'yes no'}>
            <svg
                aria-hidden="true"
                width="10"
                height="10"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d={yes ? 'M3 8.5l3 3 7-7' : 'M4 4l8 8M12 4l-8 8'} />
            </svg>
        </span>
    );
}

/** The evidence number and what it counts, when the card has one. */
export function Evidence({ evidence }: { evidence: PitchCard['evidence'] }) {
    return evidence ? (
        <div className="evidence" {...part('evidence')}>
            <span className="n">{evidence.value}</span>
            <span className="t">{evidence.label}</span>
        </div>
    ) : null;
}

/** The footer: the logo, what the card is, who drafted it and when, and its id on the right. */
export function Foot({ meta, showId = true }: { meta: CardMeta; showId?: boolean }) {
    return (
        <div className="foot" {...part('foot')}>
            <Logo className="logo" />
            <b>Planroom pitch card</b>
            <span className="sep">·</span>
            <span>Drafted by Claude</span>
            <span className="sep">·</span>
            <span>{cardDate(meta.date)}</span>
            {showId ? <span className="right">{meta.id}</span> : null}
        </div>
    );
}
