import type { CodeAnchor } from '../../shared/review';
import { TitleMarkdown } from './Markdown';
import { AnchorLabel } from './PathLabel';

/**
 * A rail entry's text, the same in every rail that lists comments or findings: where it sits in the code, as the file
 * name and its lines, over its title kept to two lines.
 */
export function RailEntryText({ anchor, title }: { anchor?: CodeAnchor | undefined; title: string }) {
    return (
        <span className="nav-text">
            {anchor && <AnchorLabel anchor={anchor} nameOnly className="nav-where" />}
            <span className="nav-name">
                <TitleMarkdown source={title} />
            </span>
        </span>
    );
}
