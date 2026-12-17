import { type ReactElement, useId } from 'react';
import type { HubConfig } from '../../shared/blocks';
import type { BlockProps } from './Block';

/** How a change to a neighbour reads, in words. */
const CHANGES = { added: 'New', changed: 'Changed', removed: 'Removed' } as const;

type Neighbour = HubConfig['uses'][number];

/**
 * A code name with soft breaks after `/`, `.`, `_`, `(` and `,` and between camelCase humps, so a narrow card breaks
 * `notifyRolloutPaused` as `notifyRollout` / `Paused` rather than mid-word.
 */
export function breakCode(name: string): (string | ReactElement)[] {
    return name
        .split(/(?<=[/._(,])|(?<=[a-z0-9])(?=[A-Z])/)
        .flatMap((part, index) => (index === 0 ? [part] : [<wbr key={index} />, part]));
}

/** A label as text, with soft breaks when it is code. */
function labelOf(label: string, code: boolean): string | (string | ReactElement)[] {
    return code ? breakCode(label) : label;
}

/** One side of the hub: its heading, then its neighbours as a list labelled by that heading. */
function Side({ side, heading, neighbours }: { side: 'users' | 'uses'; heading: string; neighbours: Neighbour[] }) {
    const id = useId();
    return (
        <div className={`hub-side hub-${side}`}>
            <span id={id} className="hub-heading">
                {heading}
            </span>
            <ul className="hub-list" aria-labelledby={id}>
                {neighbours.map((neighbour, index) => (
                    <li
                        key={`${index}-${neighbour.label}`}
                        className={`hub-node${neighbour.change ? ` is-${neighbour.change}` : ''}`}
                    >
                        <span className={`hub-label${neighbour.code ? ' is-code' : ''}`}>
                            {labelOf(neighbour.label, neighbour.code)}
                        </span>
                        {neighbour.note && <span className="hub-note">{neighbour.note}</span>}
                        {neighbour.change && <span className="hub-change">{CHANGES[neighbour.change]}</span>}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * `hub`: one thing at the centre, what uses it on the left and what it uses on the right, joined by lines drawn in
 * CSS so they follow the cards as labels wrap. A side with no neighbours is left out, and a narrow block stacks the
 * users above the centre and what it uses below.
 */
export function HubBlock({ config }: BlockProps<'hub'>) {
    const users = config.usedBy.length > 0;
    const uses = config.uses.length > 0;
    return (
        <div className="hub-block">
            <div className={`hub${users ? ' has-users' : ''}${uses ? ' has-uses' : ''}`}>
                {users && <Side side="users" heading={config.usedByLabel ?? 'Used by'} neighbours={config.usedBy} />}
                <div className="hub-center">
                    <span className={`hub-center-label${config.center.code ? ' is-code' : ''}`}>
                        {labelOf(config.center.label, config.center.code)}
                    </span>
                    {config.center.detail && <span className="hub-detail">{config.center.detail}</span>}
                </div>
                {uses && <Side side="uses" heading={config.usesLabel ?? 'Uses'} neighbours={config.uses} />}
            </div>
        </div>
    );
}
