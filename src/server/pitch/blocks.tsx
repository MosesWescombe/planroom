/** @jsxRuntime automatic */
/** @jsxImportSource satori/jsx */
import type { CardBlock, Layout } from '../../shared/pitch.js';
import { part } from './frame.js';

type Block<T extends CardBlock['type']> = Extract<CardBlock, { type: T }>;
type Side = Block<'beforeAfter'>['before'];

/** Bullet points, each with a dot. */
function Points({ points }: { points: readonly string[] }) {
    return (
        <div className="points">
            {points.map((point) => (
                <div className="pt">
                    <span className="dot" />
                    <span>{point}</span>
                </div>
            ))}
        </div>
    );
}

/** One to three headline numbers in a row. */
function Stats({ block }: { block: Block<'stats'> }) {
    return (
        <div className="stats">
            {block.items.map((item, index) => (
                <div className={index === 0 ? 'stat first' : 'stat'}>
                    <span className="v">{item.value}</span>
                    <span className="l">{item.label}</span>
                </div>
            ))}
        </div>
    );
}

/** A side's outcome: a short number, such as `~20 min`, and what it means. */
function Outcome({ outcome }: { outcome: Side['outcome'] }) {
    return outcome ? (
        <div className="outcome">
            <span className="time">{outcome.value}</span>
            <span className="why">{outcome.note}</span>
        </div>
    ) : null;
}

/** Before and after as two columns of points, for the brief and the scorecard. */
function BeforeAfterColumns({ block }: { block: Block<'beforeAfter'> }) {
    const column = (side: Side, which: 'before' | 'after', fallback: string) => (
        <div className={`side ${which}`}>
            <div className="label">
                <span className="mark" />
                <span>{side.label ?? fallback}</span>
            </div>
            <Points points={side.points} />
            <Outcome outcome={side.outcome} />
        </div>
    );
    return (
        <div className="cols">
            {column(block.before, 'before', 'Today')}
            {column(block.after, 'after', 'Proposed')}
        </div>
    );
}

/** Before and after as two panels of numbered steps with an arrow between, for the before-and-after layout. */
function BeforeAfterPanels({ block }: { block: Block<'beforeAfter'> }) {
    const panel = (side: Side, which: 'now' | 'next', fallback: string) => (
        <div className={`panel ${which}`}>
            <div className="label">{side.label ?? fallback}</div>
            <div className="steps">
                {side.points.map((point, index) => (
                    <div className="step">
                        <span className="n">{index + 1}</span>
                        <span>{point}</span>
                    </div>
                ))}
            </div>
            <Outcome outcome={side.outcome} />
        </div>
    );
    return (
        <div className="panels">
            {panel(block.before, 'now', 'Today')}
            <div className="arrow">
                <span className="disc">
                    <svg
                        aria-hidden="true"
                        width="14"
                        height="14"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <path d="M3 8h10M9 4l4 4-4 4" />
                    </svg>
                </span>
            </div>
            {panel(block.after, 'next', 'Proposed')}
        </div>
    );
}

/** A number that moves: per row, a bar for today and one for the change, sized against the larger. */
function Delta({ block }: { block: Block<'delta'> }) {
    const bar = (who: string, amount: { amount: number; text: string }, largest: number, proposed: boolean) => (
        <div className={proposed ? 'bar p' : 'bar'}>
            <span className="who">{who}</span>
            <span className="track">
                <span className="fill" style={{ width: `${largest > 0 ? Math.max(2, (amount.amount / largest) * 100) : 2}%` }} />
            </span>
            <span className="amt">{amount.text}</span>
        </div>
    );
    return (
        <div className="delta">
            {block.rows.map((row) => {
                const largest = Math.max(row.before.amount, row.after.amount);
                return (
                    <div className="dr">
                        <span className="name">{row.name}</span>
                        {bar('Today', row.before, largest, false)}
                        {bar('Proposed', row.after, largest, true)}
                    </div>
                );
            })}
        </div>
    );
}

/** Where the change sits: steps in a row, the new ones dashed and badged. */
function Flow({ block }: { block: Block<'flow'> }) {
    return (
        <div className="block-flow" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="flow">
                {block.steps.flatMap((step, index) => [
                    index > 0 ? (
                        <span className="ar">
                            <span className="line" />
                            <svg aria-hidden="true" width="7" height="8" viewBox="0 0 7 8">
                                <path d="M0 0L7 4L0 8z" fill="#cfc8ba" />
                            </svg>
                        </span>
                    ) : null,
                    <span className={step.new ? 'n new' : 'n'}>
                        {step.label}
                        {step.new ? <span className="badge">NEW</span> : null}
                    </span>
                ])}
            </div>
            {block.note ? <div className="flow-note">{block.note}</div> : null}
        </div>
    );
}

/** The change in a few lines of code, added lines green and removed lines red. */
function Code({ block }: { block: Block<'code'> }) {
    const mark = { add: '+ ', remove: '- ' } as const;
    return (
        <div className="diff">
            <div className={block.file ? 'fn' : 'fn none'}>{block.file ?? ''}</div>
            {block.lines.map((line) => (
                <div className={line.change === 'add' ? 'l add' : line.change === 'remove' ? 'l del' : 'l'}>
                    <span className="code">{`${line.change ? mark[line.change] : '  '}${line.text}`}</span>
                </div>
            ))}
        </div>
    );
}

/** Two or three ways, lettered, with at most one recommended. */
function Options({ block }: { block: Block<'options'> }) {
    return (
        <div className="opts">
            {block.items.map((item, index) => (
                <div className={item.recommended ? 'opt rec' : 'opt'}>
                    <span className="letter">{String.fromCharCode(65 + index)}</span>
                    <div className="body">
                        <div className="t">
                            <span>{item.title}</span>
                            {item.recommended ? <span className="tag">Recommended</span> : null}
                        </div>
                        <span className="note">{item.note}</span>
                    </div>
                </div>
            ))}
        </div>
    );
}

/** What the change touches: a label per group, such as repos or teams, and its items as chips. */
function Affects({ block }: { block: Block<'affects'> }) {
    return (
        <div className="aff">
            {block.groups.map((group) => (
                <div className="row">
                    <span className="label">{group.label}</span>
                    <span className="chips">
                        {group.items.map((item) => (
                            <span className="chip">{item}</span>
                        ))}
                    </span>
                </div>
            ))}
        </div>
    );
}

/** What a spike would answer: each question behind a circled question mark. */
export function Unknowns({ block }: { block: Block<'unknowns'> }) {
    return (
        <div className="unk">
            {block.items.map((item) => (
                <div className="u">
                    <span className="q">?</span>
                    <span>{item}</span>
                </div>
            ))}
        </div>
    );
}

/** Rough order and size: a dot per phase on one rail, the first filled. */
function Phases({ block }: { block: Block<'phases'> }) {
    const count = block.items.length;
    return (
        <div className="ph">
            <span className="rail" style={{ width: `${((count - 1) / count) * 100}%` }} />
            {block.items.map((item, index) => (
                <div className={index === 0 ? 'phase first' : 'phase'}>
                    <span className="dot" />
                    <span className="t">{item.name}</span>
                    <span className="size">{item.size}</span>
                </div>
            ))}
        </div>
    );
}

/** One card block as a layout draws it, marked as the part `blocks[index]`. */
export function CardBlockView({ block, index, layout }: { block: CardBlock; index: number; layout: Layout }) {
    return (
        <div className="block" {...part(`blocks[${index}]`)}>
            {blockBody(block, layout)}
        </div>
    );
}

/** The drawing for one block's content. */
function blockBody(block: CardBlock, layout: Layout) {
    switch (block.type) {
        case 'stats':
            return <Stats block={block} />;
        case 'beforeAfter':
            return layout === 'beforeAfter' ? <BeforeAfterPanels block={block} /> : <BeforeAfterColumns block={block} />;
        case 'delta':
            return <Delta block={block} />;
        case 'flow':
            return <Flow block={block} />;
        case 'code':
            return <Code block={block} />;
        case 'options':
            return <Options block={block} />;
        case 'affects':
            return <Affects block={block} />;
        case 'unknowns':
            return <Unknowns block={block} />;
        case 'phases':
            return <Phases block={block} />;
    }
}
