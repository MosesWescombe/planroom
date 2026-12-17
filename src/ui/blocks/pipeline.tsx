import type { BlockProps } from './Block';

/** The `pipeline` block. ponytail: a placeholder that lists nothing; the full renderer replaces it on this branch. */
export function PipelineBlock(_props: BlockProps<'pipeline'>) {
    return <div className="pipeline-block" />;
}
