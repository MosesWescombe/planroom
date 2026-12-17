import type { BlockProps } from './Block';

/** The `hub` block. ponytail: a placeholder that lists nothing; the full renderer replaces it on this branch. */
export function HubBlock(_props: BlockProps<'hub'>) {
    return <div className="hub-block" />;
}
