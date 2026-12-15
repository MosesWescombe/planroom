import type { CodeAnchor } from '../../shared/review';

/**
 * A file path as a reader scans it: the file name and its lines always whole, the folder before it dimmed and, when the
 * row is too narrow, cut from its start rather than its end, so the part that tells files apart stays. `nameOnly` drops
 * the folder for a space too narrow to show any of it, such as a rail; the whole path is still its tooltip.
 */
export function PathLabel({
    path,
    lines,
    nameOnly = false,
    className = ''
}: {
    path: string;
    lines?: string;
    nameOnly?: boolean;
    className?: string;
}) {
    const slash = path.lastIndexOf('/');
    const folder = path.slice(0, slash + 1);
    const name = path.slice(slash + 1);
    const where = lines ? `${path}:${lines}` : path;
    return (
        <span className={`path-label ${className}`.trim()} title={where}>
            {folder && !nameOnly && (
                // Right to left only to put the ellipsis at the start; the isolate keeps the path itself reading left to right.
                <span className="path-folder" dir="rtl">
                    <bdi dir="ltr">{folder}</bdi>
                </span>
            )}
            <span className="path-name">
                <span className="path-file">{name}</span>
                {lines && <span className="path-lines">:{lines}</span>}
            </span>
        </span>
    );
}

/** An anchor's lines as a label shows them: `40-44`, `12`, with `(old)` for the old side, or none for a whole file. */
export function anchorLines(anchor: CodeAnchor): string | undefined {
    if (anchor.start === undefined) return undefined;
    const lines = anchor.end !== undefined && anchor.end !== anchor.start ? `${anchor.start}-${anchor.end}` : `${anchor.start}`;
    return anchor.side === 'old' ? `${lines} (old)` : lines;
}

/** Where a comment or finding sits in the code, as a path label; `nameOnly` as for `PathLabel`. */
export function AnchorLabel({ anchor, nameOnly, className }: { anchor: CodeAnchor; nameOnly?: boolean; className?: string }) {
    const lines = anchorLines(anchor);
    return (
        <PathLabel
            path={anchor.file}
            {...(lines ? { lines } : {})}
            {...(nameOnly ? { nameOnly } : {})}
            {...(className ? { className } : {})}
        />
    );
}
