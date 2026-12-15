import type { ReactNode } from 'react';
import { buildTree, commonRoot, compactFolders, type Folder, fileCount } from '../fileTree';
import { ChevronIcon } from './icons';

/** A file as the tree lists it: its name in its folder and its whole path. */
export type TreeEntry = Folder['files'][number];

/** Past this many files, a tree opens folded but for the folders a caller keeps open, so a long list starts short. */
export const FOLD_OVER = 24;

/** The paths as a tree below the folders they all share, chains of single folders merged; `root` is what they share. */
export function treeOf(paths: string[]): { root: string; top: Folder } {
    const root = commonRoot(paths);
    const tree = buildTree(paths, root);
    return { root: root.join('/'), top: { ...tree, folders: tree.folders.map(compactFolders) } };
}

/**
 * One folder's subfolders, each foldable and counted, then its files, one `<li>` each from `renderFile`. `open` says
 * whether a folder starts unfolded.
 */
export function FileTree({
    folder,
    open,
    renderFile
}: {
    folder: Folder;
    open: (folder: Folder) => boolean;
    renderFile: (file: TreeEntry) => ReactNode;
}) {
    return (
        <ul className="tree-list">
            {folder.folders.map((child) => (
                <li key={child.name}>
                    <details className="tree-folder" open={open(child)}>
                        <summary>
                            <ChevronIcon />
                            <span className="tree-folder-name">{child.name}/</span>
                            <span className="tree-count">{fileCount(child)}</span>
                        </summary>
                        <FileTree folder={child} open={open} renderFile={renderFile} />
                    </details>
                </li>
            ))}
            {folder.files.map(renderFile)}
        </ul>
    );
}
