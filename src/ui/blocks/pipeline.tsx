import { WarningIcon } from '../components/icons';
import { LinkedText } from '../components/LinkedText';
import type { BlockProps } from './Block';

/** How a step's change reads on its tag. */
const CHANGES = { added: 'New', changed: 'Changed', removed: 'Removed' } as const;

/** The data on the line after a step or before the first, with the step's warning beside it. */
function PipelineData({ shape, warn, prefix }: { shape?: string; warn?: string; prefix: string }) {
    return (
        <div className="pipeline-data">
            {shape && (
                <span className="pipeline-shape">
                    <span className="visually-hidden">{prefix}: </span>
                    {shape}
                </span>
            )}
            {warn && (
                <span className="pipeline-warn">
                    <WarningIcon size={14} />
                    <span>
                        <span className="visually-hidden">Warning: </span>
                        <LinkedText text={warn} />
                    </span>
                </span>
            )}
        </div>
    );
}

/**
 * A straight chain of steps, top to bottom, each a card with its label and what it does. The data after each step sits
 * on the line to the next, with any warning beside it. The column wraps its text and never scrolls sideways.
 */
export function PipelineBlock({ config }: BlockProps<'pipeline'>) {
    const last = config.steps.length - 1;
    return (
        <div className="pipeline-block">
            {config.input && <PipelineData shape={config.input} prefix="Data in" />}
            <ol className="pipeline-steps">
                {config.steps.map((step, index) => (
                    <li key={index} className={`pipeline-step${step.change ? ` is-${step.change}` : ''}`}>
                        <div className="pipeline-card">
                            <div className="pipeline-head">
                                <span className={`pipeline-label${step.code ? ' is-code' : ''}`}>{step.label}</span>
                                {step.change && <span className="pipeline-change">{CHANGES[step.change]}</span>}
                            </div>
                            {step.does && (
                                <span className="pipeline-does">
                                    <LinkedText text={step.does} />
                                </span>
                            )}
                        </div>
                        {(index < last || step.out || step.warn) && (
                            <PipelineData shape={step.out} warn={step.warn} prefix="Data out" />
                        )}
                    </li>
                ))}
            </ol>
        </div>
    );
}
