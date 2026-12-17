import type { BlockConfigs } from '../../shared/blocks';
import { CheckIcon, CloseIcon, WarningIcon } from '../components/icons';
import { TitleMarkdown } from '../components/Markdown';
import type { BlockProps } from './Block';

type Tone = BlockConfigs['rules']['rules'][number]['tone'];
type Change = NonNullable<BlockConfigs['rules']['rules'][number]['change']>;

/** How each tone shows beside its colour: an icon, and the word a screen reader hears. Neutral has neither. */
const TONES = {
    ok: { Icon: CheckIcon, words: 'success' },
    error: { Icon: CloseIcon, words: 'error' },
    warning: { Icon: WarningIcon, words: 'warning' }
} as const;

/** How a change to a rule reads. */
const CHANGES: Record<Change, string> = { added: 'New', changed: 'Changed', removed: 'Removed' };

/** A result as a chip in its tone's colour, with the tone's icon and word so colour is never the only sign. */
function Result({ result, tone }: { result: string; tone: Tone }) {
    const marked = tone === 'neutral' ? undefined : TONES[tone];
    return (
        <span className={`rule-result is-${tone}`}>
            {marked && (
                <span className="rule-result-icon" aria-hidden="true">
                    <marked.Icon size={12} />
                </span>
            )}
            <span>
                <TitleMarkdown source={result} />
                {marked && <span className="visually-hidden"> ({marked.words})</span>}
            </span>
        </span>
    );
}

/** What the change does to a rule, in words. */
function ChangeMark({ change }: { change: Change | undefined }) {
    return change ? <span className={`rule-change is-${change}`}>{CHANGES[change]}</span> : null;
}

/**
 * Checks run in order, numbered, each with its condition and result, where the first match wins; then the result when
 * none match and the step every path ends in.
 */
export function RulesBlock({ config }: BlockProps<'rules'>) {
    const { otherwise, always } = config;
    return (
        <div className="rules-block">
            <p className="rules-head">
                {config.subject && (
                    <span className="rules-subject">
                        <TitleMarkdown source={config.subject} />
                    </span>
                )}{' '}
                <span className="rules-order">Checked in order. The first match wins.</span>
            </p>
            <ol className="rules-list">
                {config.rules.map((rule, index) => (
                    <li key={index} className={`rule${rule.change ? ` is-${rule.change}` : ''}`}>
                        <span className="rule-mark">{index + 1}</span>
                        <span className="rule-when">
                            <span className="rule-condition">
                                <TitleMarkdown source={rule.when} />
                            </span>
                            <ChangeMark change={rule.change} />
                            {rule.code && <code className="rule-code">{rule.code}</code>}
                        </span>
                        <Result result={rule.result} tone={rule.tone} />
                    </li>
                ))}
            </ol>
            {otherwise && (
                <div className={`rule is-otherwise${otherwise.change ? ` is-${otherwise.change}` : ''}`}>
                    <span className="rule-mark" aria-hidden="true" />
                    <span className="rule-when">
                        <span className="rule-condition">Otherwise</span>
                        <ChangeMark change={otherwise.change} />
                    </span>
                    <Result result={otherwise.result} tone={otherwise.tone} />
                </div>
            )}
            {always && (
                <div className="rule is-always">
                    <span className="rule-mark" aria-hidden="true">
                        →
                    </span>
                    <span className="rule-when">
                        <span className="rule-condition">Then, every time</span>
                    </span>
                    <Result result={always.result} tone={always.tone} />
                </div>
            )}
        </div>
    );
}
