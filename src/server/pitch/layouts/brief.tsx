/** @jsxRuntime automatic */
/** @jsxImportSource satori/jsx */
import { layoutBlocks } from '../../../shared/pitch.js';
import { CardBlockView, Unknowns } from '../blocks.js';
import { ASK_WORDS, Evidence, Foot, KindChip, type LayoutProps, levelWords, Page, Pips, part, Tick, Where } from '../frame.js';

/**
 * Layout A, the brief (`docs/pitch-cards/src/a-brief.html`): the blocks stacked under the pitch, a row of ratings,
 * then the ask on a tinted band, with the first `unknowns` block beside it.
 */
export function Brief({ card, meta }: LayoutProps) {
    const beside = card.blocks.findIndex((block) => block.type === 'unknowns');
    const besideBlock = card.blocks[beside];
    const { assessment, ask } = card;
    const ratings = (['impact', 'effort', 'risk'] as const).map((rated) => ({ rated, rating: assessment[rated] }));
    return (
        <Page layout="brief">
            <div className={`card ${card.kind} brief edge`}>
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
                {layoutBlocks(card, 'brief')
                    .filter(({ index }) => index !== beside)
                    .map(({ block, index }) => (
                        <CardBlockView key={index} block={block} index={index} layout="brief" />
                    ))}
                <div className="assess">
                    {ratings.map(({ rated, rating }, index) => (
                        <div className={index === 0 ? 'cell first' : 'cell'} {...part(`assessment.${rated}`)}>
                            <span className="label">{rated}</span>
                            <div className="row">
                                <Pips rated={rated} level={rating.level} />
                                <span>{levelWords(rated, rating.level)}</span>
                            </div>
                            <span className="note">{rating.note}</span>
                        </div>
                    ))}
                    {assessment.reversible ? (
                        <div className="cell" {...part('assessment.reversible')}>
                            <span className="label">Reversible</span>
                            <div className="row">
                                <Tick yes={assessment.reversible.yes} />
                                <span>{assessment.reversible.yes ? 'Yes' : 'No'}</span>
                            </div>
                            <span className="note">{assessment.reversible.note}</span>
                        </div>
                    ) : null}
                </div>
                <div className="ask">
                    <div className="decide" {...part('ask')}>
                        <span className="label">{ASK_WORDS[ask.type].label}</span>
                        <span className="do">{ask.text}</span>
                    </div>
                    {besideBlock?.type === 'unknowns' ? (
                        <div className="answers" {...part(`blocks[${beside}]`)}>
                            <span className="label">{ASK_WORDS[ask.type].answers}</span>
                            <Unknowns block={besideBlock} />
                        </div>
                    ) : null}
                </div>
                <Foot meta={meta} />
            </div>
        </Page>
    );
}
