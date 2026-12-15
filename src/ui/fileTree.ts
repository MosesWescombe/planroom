/**
 * File paths as a tree of folders, shared by every list of files the page shows: the review's file picker and diff,
 * the read-through's files and the fileTree block.
 */

/** A folder of the tree: its name, the folders under it and the files in it. */
export interface Folder {
    name: string;
    folders: Folder[];
    files: { name: string; path: string }[];
}

/** The folders every path shares, as segments: the most common root, which the tree starts from. */
export function commonRoot(paths: string[]): string[] {
    const dirs = paths.map((path) => path.split('/').slice(0, -1));
    const [first = [], ...rest] = dirs;
    const shared = first.findIndex((segment, depth) => rest.some((dir) => dir[depth] !== segment));
    return first.slice(0, shared === -1 ? first.length : shared);
}

/** The paths as a tree of folders below `root`. */
export function buildTree(paths: string[], root: string[]): Folder {
    const top: Folder = { name: root.join('/'), folders: [], files: [] };
    for (const path of paths) {
        const segments = path.split('/').slice(root.length);
        const name = segments.pop() ?? path;
        let folder = top;
        for (const segment of segments) {
            let next = folder.folders.find((candidate) => candidate.name === segment);
            if (!next) {
                next = { name: segment, folders: [], files: [] };
                folder.folders.push(next);
            }
            folder = next;
        }
        folder.files.push({ name, path });
    }
    return top;
}

/** `folder` with each chain of folders that hold only one folder merged into one, `a/b/c`, as VS Code's compact folders. */
export function compactFolders(folder: Folder): Folder {
    let { name, folders, files } = folder;
    while (folders.length === 1 && files.length === 0) {
        const [only] = folders as [Folder];
        name = `${name}/${only.name}`;
        ({ folders, files } = only);
    }
    return { name, folders: folders.map(compactFolders), files };
}

/** How many files `folder` holds, in it and in every folder under it. */
export function fileCount(folder: Folder): number {
    return folder.files.length + folder.folders.reduce((sum, child) => sum + fileCount(child), 0);
}
