import { describe, expect, it } from 'vitest';
import { buildTree, commonRoot, compactFolders, placePopup } from './FileTreeSelect';

describe('FileTreeSelect', () => {
    const paths = ['src/ui/a.ts', 'src/ui/x/b.ts', 'src/ui/x/c.ts'];

    it('starts the tree at the folders every path shares', () => {
        expect(commonRoot(paths)).toEqual(['src', 'ui']);
        expect(commonRoot(['src/a.ts', 'lib/b.ts'])).toEqual([]);
        expect(commonRoot(['src/a.ts'])).toEqual(['src']);
    });

    it('nests the files below that root', () => {
        const tree = buildTree(paths, commonRoot(paths));
        expect(tree.files.map((file) => file.path)).toEqual(['src/ui/a.ts']);
        expect(tree.folders.map((folder) => [folder.name, folder.files.length])).toEqual([['x', 2]]);
    });

    it('merges folders that hold only one folder into one, down to the first that holds more', () => {
        const deep = ['app/a.ts', 'app/controllers/devices/templates/b.ts', 'app/controllers/devices/templates/x/c.ts'];
        const tree = compactFolders(buildTree(deep, commonRoot(deep)));
        expect(tree.folders.map((folder) => folder.name)).toEqual(['controllers/devices/templates']);
        expect(tree.folders[0]?.files.map((file) => file.name)).toEqual(['b.ts']);
        expect(tree.folders[0]?.folders.map((folder) => folder.name)).toEqual(['x']);
    });

    it('opens the popup under its button, fixed to the window, as tall as the room under it allows', () => {
        expect(placePopup({ top: 100, bottom: 130, left: 40 }, 800)).toEqual({ top: 134, left: 40, maxHeight: 320 });
        expect(placePopup({ top: 500, bottom: 530, left: 40 }, 720)).toEqual({ top: 534, left: 40, maxHeight: 182 });
    });

    it('opens the popup above its button when the room under it is short and there is more above', () => {
        expect(placePopup({ top: 600, bottom: 630, left: 40 }, 700)).toEqual({ bottom: 104, left: 40, maxHeight: 320 });
        expect(placePopup({ top: 100, bottom: 130, left: 40 }, 200)).toEqual({ bottom: 104, left: 40, maxHeight: 92 });
        // Short on both sides, it takes whichever side has more room: here, under.
        expect(placePopup({ top: 60, bottom: 90, left: 40 }, 200)).toEqual({ top: 94, left: 40, maxHeight: 102 });
    });
});
