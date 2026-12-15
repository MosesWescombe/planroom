/** @jsxRuntime automatic */
/** @jsxImportSource satori/jsx */
import { layoutBlocks } from '../../../shared/pitch.js';
import { CardBlockView } from '../blocks.js';
import { ASK_WORDS, Evidence, Foot, KindChip, type LayoutProps, levelWords, Page, Pips, part, Tick, Where } from '../frame.js';

/**
 * Layout C, the scorecard (`docs/pitch-cards/src/c-scorecard.html`): the pitch and one or two blocks on the left, and
 * a dark decision panel on the right with the ratings, the evidence number and the ask as the next step.
 */
export function Scorecard({ card, meta }: LayoutProps) {
    const { assessment, ask } = card;
    return (
        <Page layout="scorecard">
            <div className={`card ${card.kind} sc`}>
                <div className="main">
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
                    <div className="blocks">
                        {layoutBlocks(card, 'scorecard').map(({ block, index }) => (
                            <CardBlockView key={index} block={block} index={index} layout="scorecard" />
                        ))}
                    </div>
                    <Foot meta={meta} showId={false} />
                </div>
                <div className="side">
                    <span className="q">{ASK_WORDS[ask.type].question}</span>
                    <div className="score">
                        {(['impact', 'effort', 'risk'] as const).map((rated) => (
                            <div className="r" {...part(`assessment.${rated}`)}>
                                <span className="label k">{rated}</span>
                                <div className="v">
                                    <span className="lv">
                                        <Pips rated={rated} level={assessment[rated].level} />
                                        <span>{levelWords(rated, assessment[rated].level)}</span>
                                    </span>
                                    <span className="note">{assessment[rated].note}</span>
                                </div>
                            </div>
                        ))}
                        {assessment.reversible ? (
                            <div className="r" {...part('assessment.reversible')}>
                                <span className="label k">Undo</span>
                                <div className="v">
                                    <span className="lv">
                                        <Tick yes={assessment.reversible.yes} />
                                        <span>{assessment.reversible.yes ? 'Yes' : 'No'}</span>
                                    </span>
                                    <span className="note">{assessment.reversible.note}</span>
                                </div>
                            </div>
                        ) : null}
                    </div>
                    <Evidence evidence={card.evidence} />
                    <div className="next" {...part('ask')}>
                        <span className="label">{ASK_WORDS[ask.type].next}</span>
                        <span className="p">{ask.text}</span>
                    </div>
                </div>
            </div>
        </Page>
    );
}
