/** @jsxRuntime automatic */
/** @jsxImportSource satori/jsx */
import {
    ASK_WORDS,
    cardDate,
    Evidence,
    KindChip,
    type LayoutProps,
    Logo,
    levelWords,
    Page,
    Pips,
    part,
    Tick,
    Where
} from '../frame.js';

/**
 * Layout D, the banner (`docs/pitch-cards/src/d-banner.html`): one strip for the top of a ticket, with the title, the
 * pitch, and the ratings and ask on one line. It holds no blocks, and shows each rating's level without its note.
 */
export function Banner({ card, meta }: LayoutProps) {
    const { assessment, ask } = card;
    return (
        <Page layout="banner">
            <div className={`card ${card.kind} bn edge`}>
                <div className="top">
                    <KindChip kind={card.kind} />
                    <Where where={card.where} />
                    <span className="brand" {...part('foot')}>
                        <Logo />
                        <span>{`Planroom pitch card · ${cardDate(meta.date)}`}</span>
                    </span>
                </div>
                <div className="title" {...part('title')}>
                    {card.title}
                </div>
                <div className="pitch" {...part('pitch')}>
                    {card.pitch}
                </div>
                <Evidence evidence={card.evidence} />
                <div className="strip">
                    {(['impact', 'effort', 'risk'] as const).map((rated) => (
                        <span className="m" {...part(`assessment.${rated}`)}>
                            <span className="label">{rated}</span>
                            <Pips rated={rated} level={assessment[rated].level} />
                            <span>{levelWords(rated, assessment[rated].level, true)}</span>
                        </span>
                    ))}
                    {assessment.reversible ? (
                        <span className="m" {...part('assessment.reversible')}>
                            <span className="label">Undo</span>
                            <Tick yes={assessment.reversible.yes} />
                        </span>
                    ) : null}
                    <span className="ask" {...part('ask')}>
                        <span className="label">{ASK_WORDS[ask.type].tag}</span>
                        <span className="do">{ask.text}</span>
                    </span>
                </div>
            </div>
        </Page>
    );
}
