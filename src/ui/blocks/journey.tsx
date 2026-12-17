import type { BlockProps } from './Block';

/** The `journey` block. ponytail: a placeholder that lists nothing; the full renderer replaces it on this branch. */
export function JourneyBlock(_props: BlockProps<'journey'>) {
    return <div className="journey-block" />;
}
