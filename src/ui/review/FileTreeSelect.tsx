import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import { ChevronIcon } from '../components/icons';
import { buildTree, commonRoot, type Folder } from '../fileTree';

/** The room kept between the popup and its button, and between the popup and the window's edge. */
const POPUP_GAP = 4;
/** The tallest the popup grows. */
const POPUP_HEIGHT = 320;
/** With less room than this under its button, the popup opens above the button when there is more room there. */
const POPUP_ROOM = 160;

/**
 * Where the popup sits, fixed to the window so a scrolling container (a dialog, say) cannot cut it off: under
 * `button`, or above it when the room under it is short and there is more above, as tall as that room allows.
 */
export function placePopup(button: Pick<DOMRect, 'top' | 'bottom' | 'left'>, windowHeight: number): CSSProperties {
    const below = windowHeight - button.bottom - POPUP_GAP * 2;
    const above = button.top - POPUP_GAP * 2;
    if (below >= POPUP_ROOM || below >= above)
        return { top: button.bottom + POPUP_GAP, left: button.left, maxHeight: Math.min(POPUP_HEIGHT, Math.max(below, 0)) };
    return { bottom: windowHeight - button.top + POPUP_GAP, left: button.left, maxHeight: Math.min(POPUP_HEIGHT, above) };
}

function FolderList({ folder, value, onPick }: { folder: Folder; value: string; onPick: (path: string) => void }) {
    return (
        <ul className="file-tree-list">
            {folder.folders.map((child) => (
                <li key={child.name}>
                    <span className="file-tree-folder">
                        <ChevronIcon /> {child.name}
                    </span>
                    <FolderList folder={child} value={value} onPick={onPick} />
                </li>
            ))}
            {folder.files.map((file) => (
                <li key={file.path}>
                    <button
                        type="button"
                        className="file-tree-file"
                        aria-current={file.path === value}
                        onClick={() => onPick(file.path)}
                    >
                        {file.name}
                    </button>
                </li>
            ))}
        </ul>
    );
}

/** A dropdown of `paths` shown as a tree from their most common root, in place of a flat select. */
export function FileTreeSelect({
    paths,
    value,
    onChange,
    noneLabel
}: {
    paths: string[];
    value: string;
    onChange: (path: string) => void;
    /** Offers an entry above the tree that picks no file (an empty path), under this name. */
    noneLabel?: string;
}) {
    const [open, setOpen] = useState(false);
    const [place, setPlace] = useState<CSSProperties>();
    const button = useRef<HTMLButtonElement>(null);
    // Keeps the open popup by its button as anything around it scrolls or the window resizes.
    useLayoutEffect(() => {
        if (!open) return;
        const update = () => button.current && setPlace(placePopup(button.current.getBoundingClientRect(), window.innerHeight));
        update();
        window.addEventListener('scroll', update, true);
        window.addEventListener('resize', update);
        return () => {
            window.removeEventListener('scroll', update, true);
            window.removeEventListener('resize', update);
        };
    }, [open]);
    const root = commonRoot(paths);
    const tree = buildTree(paths, root);
    return (
        <div
            className="file-tree-select"
            onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
            onBlur={(event) => event.currentTarget.contains(event.relatedTarget) || setOpen(false)}
        >
            <button
                ref={button}
                type="button"
                className="field-select file-tree-button"
                aria-label="File"
                aria-haspopup="true"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <span className="file-tree-value">
                    {(value ? value.split('/').slice(root.length).join('/') : noneLabel) || 'Choose a file'}
                </span>
                <ChevronIcon />
            </button>
            {open && (
                <div className="file-tree-popup" style={place}>
                    {noneLabel !== undefined && (
                        <button
                            type="button"
                            className="file-tree-file"
                            aria-current={value === ''}
                            onClick={() => {
                                onChange('');
                                setOpen(false);
                            }}
                        >
                            {noneLabel}
                        </button>
                    )}
                    {root.length > 0 && <div className="file-tree-root mono small muted">{tree.name}/</div>}
                    <FolderList
                        folder={tree}
                        value={value}
                        onPick={(path) => {
                            onChange(path);
                            setOpen(false);
                        }}
                    />
                </div>
            )}
        </div>
    );
}
