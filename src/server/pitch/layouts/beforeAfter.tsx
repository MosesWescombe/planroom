/** @jsxRuntime automatic */
/** @jsxImportSource satori/jsx */
import { layoutBlocks } from '../../../shared/pitch.js';
import { CardBlockView } from '../blocks.js';
import { ASK_WORDS, Evidence, Foot, KindChip, type LayoutProps, levelWords, Page, Pips, part, Tick, Where } from '../frame.js';

/**
 * Layout B, before and after (`docs/pitch-cards/src/b-before-after.html`): the `beforeAfter` block as two panels of
 * numbered steps, any other block under it, then the ratings and a dark ask box on one strip. The strip shows each
 * rating's level without its note.
 */
export function BeforeAfter({ card, meta }: LayoutProps) {
    const blocks = layoutBlocks(card, 'beforeAfter');
    const { assessment, ask } = card;
    return (
        <Page layout="beforeAfter">
            <div className={`card ${card.kind} ba edge`}>
                <div className="top">
                    <KindChip kind={card.kind} />
                    <Where where={card.where} />
                </div>
                <div className="title" {...part('title')}>
                    {card.title}
                </div>
                <div className="pitch" {...part('pitch')}>
                    {card.pitch}
                </div>
                <Evidence evidence={card.evidence} />
                {blocks.map(({ block, index }) => (
                    <CardBlockView key={index} block={block} index={index} layout="beforeAfter" />
                ))}
                <div className="bottom">
                    {(['impact', 'effort', 'risk'] as const).map((rated) => (
                        <div className="m" {...part(`assessment.${rated}`)}>
                            <span className="label">{rated}</span>
                            <span className="v">
                                <Pips rated={rated} level={assessment[rated].level} />
                                <span>{levelWords(rated, assessment[rated].level)}</span>
                            </span>
                        </div>
                    ))}
                    {assessment.reversible ? (
                        <div className="m" {...part('assessment.reversible')}>
                            <span className="label">Reversible</span>
                            <span className="v">
                                <Tick yes={assessment.reversible.yes} />
                                <span>{assessment.reversible.yes ? 'Yes' : 'No'}</span>
                            </span>
                        </div>
                    ) : null}
                    <div className="ask" {...part('ask')}>
                        <span className="label">{ASK_WORDS[ask.type].tag}</span>
                        <span>{ask.text}</span>
                    </div>
                </div>
                <Foot meta={meta} />
            </div>
        </Page>
    );
}
