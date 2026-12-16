import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkBlockConfig } from '../../shared/blocks';
import { defined, makeView, renderWith, storeWith } from '../../test/harness';
import { BlockView } from '../blocks/Block';
import { Attachments } from '../components/Attachments';
import { CodeViewer, nowRows, oldCodePlace, PseudoCode, parsePatch } from './CodeViewer';
import { blockLength, foldRanges, indentLevel } from './folding';
import { guessLanguage, highlightLines, looksLikeCode } from './highlight';
import { diffWordSpans, markWords, WORD_CHANGE, wordChanges } from './wordDiff';
import { setCodeWrap } from './wrap';

const TS = [
    'export function take(key: string): boolean {',
    '    const tokens = store.get(key) ?? capacity;',
    '    if (tokens < 1) {',
    '        return false;',
    '    }',
    '',
    '    store.set(key, tokens - 1);',
    '    return true;',
    '}',
    'const limit = 60;'
].join('\n');

const PROSE =
    'Thanks for the write-up. I think the rollout order is right but I am not sure about the fail-open default. ' +
    'If Redis is down for more than a minute we should page someone, and the limiter should log every request it ' +
    'lets through so we can see what we missed.\n\nAlso, for the free tier, can we start with a lower burst and ' +
    'raise it later? The team plan looks fine to me, and the error should say when the caller can try again.';

describe('folding', () => {
    it('folds each line over the deeper-indented lines after it, keeping the closing line in view', () => {
        expect(foldRanges(TS.split('\n').map(indentLevel))).toEqual(
            new Map([
                [2, 3],
                [0, 7]
            ])
        );
    });

    it('leaves trailing blank lines out of a fold and counts tabs to the next tab stop', () => {
        expect(foldRanges(['a:', '  b: 1', '', 'c: 2'].map(indentLevel))).toEqual(new Map([[0, 1]]));
        expect(indentLevel('\tx')).toBe(4);
        expect(indentLevel('  \tx')).toBe(4);
        expect(indentLevel('   ')).toBeUndefined();
    });

    it('measures a block from its header to its closing line', () => {
        expect(blockLength(TS.split('\n'))).toBe(9);
        expect(blockLength(['const limit = 60;', 'const burst = 5;'])).toBe(1);
        expect(blockLength(['function take(', '    key: string', '): boolean {', '    return true;', '}', 'x();'])).toBe(5);
        expect(blockLength(['def take(key):', '    return True', '', 'limit = 60'])).toBe(2);
    });

    it('folds a diff hunk under its header', () => {
        expect(foldRanges([-1, 0, 0, -1, 0])).toEqual(
            new Map([
                [0, 2],
                [3, 4]
            ])
        );
    });
});

describe('highlighting', () => {
    it('tells code from prose', () => {
        expect(looksLikeCode(TS)).toBe(true);
        expect(looksLikeCode('def take(self, key):\n    if key in self.store:\n        return True\n    return False')).toBe(
            true
        );
        expect(looksLikeCode('SELECT o.id\nFROM orders o\nJOIN customers c ON c.id = o.customer_id\nWHERE c.plan = 1;')).toBe(
            true
        );
        expect(looksLikeCode('{"a": 1}')).toBe(true);
        expect(looksLikeCode(PROSE)).toBe(false);
        expect(looksLikeCode('- Check the retry header\n- Add the fail-open metric\n- Page on-call after a minute')).toBe(false);
    });

    it('guesses the language of a paste', () => {
        expect(guessLanguage(TS)).toBe('typescript');
        expect(guessLanguage('{\n  "a": [1, 2]\n}')).toBe('json');
        expect(guessLanguage('def take(self, key):\n    return key in self.store')).toBe('python');
    });

    it('carries a span across line breaks, so a block comment colours every line it covers', () => {
        const lines = highlightLines('/* one\ntwo */\nconst x = 1;', 'ts');
        expect(lines[0]).toEqual([{ text: '/* one', scopes: ['hljs-comment'] }]);
        expect(lines[1]).toEqual([{ text: 'two */', scopes: ['hljs-comment'] }]);
        expect(lines[2]).toContainEqual({ text: 'const', scopes: ['hljs-keyword'] });
    });

    it("colours pseudo code's control words, values, calls, properties and comments, leaving its prose and apostrophes plain", () => {
        const scoped = (line: number) =>
            highlightLines("if attempt >= policy.maxAttempts -> no   # out of tries\nwait backoff(2), it's 800ms", 'pseudo')
                [line]!.filter((token) => token.scopes.length > 0)
                .map((token) => [token.text, token.scopes.at(-1)]);
        expect(scoped(0)).toEqual([
            ['if', 'hljs-keyword'],
            ['maxAttempts', 'hljs-property'],
            ['->', 'hljs-keyword'],
            ['no', 'hljs-literal'],
            ['# out of tries', 'hljs-comment']
        ]);
        expect(scoped(1)).toEqual([
            ['backoff', 'hljs-title function_'],
            ['2', 'hljs-number'],
            ['800ms', 'hljs-number']
        ]);
    });

    it('renders pseudo code coloured, its text exactly as written', () => {
        const source = 'if attempt >= 4 -> no\n\nreturn "done"';
        const { container } = render(<PseudoCode source={source} aria-label="Pseudo code" />);
        expect(screen.getByLabelText('Pseudo code').textContent).toBe(source);
        expect([...container.querySelectorAll('.hljs-keyword')].map((span) => span.textContent)).toEqual(['if', '->', 'return']);
        expect(container.querySelector('.hljs-string')?.textContent).toBe('"done"');
    });

    it('gives plain lines for an unknown language', () => {
        expect(highlightLines('a\n\nb', 'no-such-language')).toEqual([
            [{ text: 'a', scopes: [] }],
            [],
            [{ text: 'b', scopes: [] }]
        ]);
    });
});

describe('CodeViewer', () => {
    it('highlights, numbers from the start line and names its lines', () => {
        const { container } = render(<CodeViewer source={TS} start={40} language="ts" title="limiter.ts" label="Excerpt" />);
        const lines = screen.getByRole('group', { name: 'Excerpt' });
        expect(container.querySelector('.hljs-keyword')).toHaveTextContent('export');
        expect(within(lines).getByText('40')).toBeInTheDocument();
        expect(screen.getByText('limiter.ts')).toBeInTheDocument();
        expect(screen.getByText('ts')).toBeInTheDocument();
        expect(screen.queryByRole('group', { name: 'Diff view' })).toBeNull();
    });

    it('folding a snippet: a function folds to one line with its closing brace in view and unfolds again, and a block folds on its own', async () => {
        const user = userEvent.setup();
        render(<CodeViewer source={TS} language="ts" label="Code" />);
        const lines = screen.getByRole('group', { name: 'Code' });
        await user.click(screen.getByRole('button', { name: 'Fold 7 lines' }));
        expect(lines).not.toHaveTextContent('store.set');
        expect([...lines.querySelectorAll('.line-text')].map((line) => line.textContent)).toContain('}');
        expect(lines).toHaveTextContent('const limit = 60;');
        expect(screen.getByRole('button', { name: 'Unfold 7 lines' })).toHaveAttribute('aria-expanded', 'false');
        await user.click(screen.getByRole('button', { name: 'Unfold 7 lines' }));
        expect(lines).toHaveTextContent('store.set');
        await user.click(screen.getByRole('button', { name: 'Fold 1 line' }));
        expect(lines).not.toHaveTextContent('return false');
        expect(lines).toHaveTextContent('store.set');
    });

    it('folds and unfolds everything at once', async () => {
        const user = userEvent.setup();
        render(<CodeViewer source={TS} language="ts" label="Code" />);
        const lines = screen.getByRole('group', { name: 'Code' });
        await user.click(screen.getByRole('button', { name: 'Fold all' }));
        expect(lines).not.toHaveTextContent('tokens');
        await user.click(screen.getByRole('button', { name: 'Unfold all' }));
        expect(lines).toHaveTextContent('return false');
    });

    it('copies its source', async () => {
        const user = userEvent.setup();
        render(<CodeViewer source={TS} language="ts" label="Code" />);
        await user.click(screen.getByRole('button', { name: 'Copy' }));
        expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
        expect(await navigator.clipboard.readText()).toBe(TS);
    });

    it('highlights both sides of a diff and folds each hunk', async () => {
        const user = userEvent.setup();
        const patch =
            '@@ -1,2 +1,2 @@\n-const retries = 3;\n+const retries = 1;\n export default retries;\n@@ -9 +9 @@\n-let a = 1;';
        const { container } = render(<CodeViewer source={patch} format="diff" language="ts" label="Proposed change" />);
        const removed = container.querySelector('.code-line.is-remove');
        expect(removed).toHaveTextContent('Removed: const retries = 3;');
        expect(removed?.querySelector('.hljs-keyword')).toHaveTextContent('const');
        await user.click(screen.getByRole('button', { name: 'Fold 3 lines' }));
        expect(screen.getByRole('group', { name: 'Proposed change' })).not.toHaveTextContent('export default');
    });

    it('shows a diff inline or either side alone, numbered as in that file, and copies what it shows', async () => {
        const user = userEvent.setup();
        const patch =
            '@@ -12,3 +12,4 @@\n const redis = new Redis({\n-  maxRetries: 3,\n+  maxRetries: 1,\n+  timeout: 50,\n });';
        const { container } = render(<CodeViewer source={patch} format="diff" language="ts" label="Proposed change" />);
        const gutter = () => [...container.querySelectorAll('.line-number')].map((number) => number.textContent);
        expect(screen.getByRole('button', { name: 'Inline' })).toHaveAttribute('aria-pressed', 'true');
        // Inline, each line shows its old and its new number, then the sign of a changed line.
        expect(gutter()).toEqual(['', '', '12', '12', '13', '', '', '13', '', '14', '14', '15']);
        expect([...container.querySelectorAll('.line-sign')].map((sign) => sign.textContent)).toEqual([
            '',
            '',
            '−',
            '+',
            '+',
            ''
        ]);

        await user.click(screen.getByRole('button', { name: 'Original' }));
        expect(screen.getByRole('button', { name: 'Original' })).toHaveAttribute('aria-pressed', 'true');
        expect(gutter()).toEqual(['', '12', '13', '14']);
        expect(screen.getByRole('group', { name: 'Proposed change' })).not.toHaveTextContent('timeout');

        await user.click(screen.getByRole('button', { name: 'New' }));
        expect(gutter()).toEqual(['', '12', '13', '14', '15']);
        expect(screen.getByRole('group', { name: 'Proposed change' })).not.toHaveTextContent('maxRetries: 3');
        await user.click(screen.getByRole('button', { name: 'Copy' }));
        await screen.findByRole('button', { name: 'Copied' });
        expect(await navigator.clipboard.readText()).toBe('const redis = new Redis({\n  maxRetries: 1,\n  timeout: 50,\n});');
    });

    it('skips git headers before the first hunk and keeps the no-newline marker out of the lines', async () => {
        const patch = [
            'diff --git a/retries.ts b/retries.ts',
            'index 1a2b3c4..5d6e7f8 100644',
            '--- a/retries.ts',
            '+++ b/retries.ts',
            '@@ -1,2 +1,2 @@',
            ' export const a = 1;',
            '-export const retries = 3;',
            '\\ No newline at end of file',
            '+export const retries = 1;',
            '\\ No newline at end of file'
        ].join('\n');
        expect(parsePatch(patch).map((line) => [line.kind, line.oldNumber, line.number, line.text])).toEqual([
            ['hunk', undefined, undefined, '@@ -1,2 +1,2 @@'],
            ['context', 1, 1, 'export const a = 1;'],
            ['remove', 2, undefined, 'export const retries = 3;'],
            ['add', undefined, 2, 'export const retries = 1;']
        ]);
        const user = userEvent.setup();
        render(<CodeViewer source={patch} format="diff" language="ts" label="Proposed change" />);
        await user.click(screen.getByRole('button', { name: 'Original' }));
        await user.click(screen.getByRole('button', { name: 'Copy' }));
        await screen.findByRole('button', { name: 'Copied' });
        expect(await navigator.clipboard.readText()).toBe('export const a = 1;\nexport const retries = 3;');
    });
});

describe('word marks in a diff', () => {
    it('marks the words a changed line changed, and none where the lines share too little', () => {
        expect(wordChanges('send(job, 3)', 'send(job, policy)')).toEqual({ removed: [[10, 11]], added: [[10, 16]] });
        expect(wordChanges('const a = 1;', 'return everything();')).toBeUndefined();
        expect(wordChanges('same', 'same')).toBeUndefined();
    });

    it('pairs removed lines with the added lines after them, first with first', () => {
        const rows = [
            { kind: 'context', text: 'keep' },
            { kind: 'remove', text: 'let a = 1;' },
            { kind: 'remove', text: 'let b = 2;' },
            { kind: 'add', text: 'let a = 10;' },
            { kind: 'context', text: 'tail' }
        ];
        expect(diffWordSpans(rows)).toEqual([undefined, [[8, 9]], undefined, [[8, 10]], undefined]);
    });

    it('splits highlight tokens at the changed words and keeps their scopes', () => {
        const tokens = [
            { text: 'let', scopes: ['hljs-keyword'] },
            { text: ' a = ', scopes: [] },
            { text: '10', scopes: ['hljs-number'] }
        ];
        expect(markWords(tokens, [[4, 5]])).toEqual([
            { text: 'let', scopes: ['hljs-keyword'] },
            { text: ' ', scopes: [] },
            { text: 'a', scopes: [WORD_CHANGE] },
            { text: ' = ', scopes: [] },
            { text: '10', scopes: ['hljs-number'] }
        ]);
    });

    it('shows the changed words inside the lines of an inline diff', () => {
        const patch = '@@ -1,2 +1,2 @@\n-const retries = 3;\n+const retries = 1;\n export default retries;';
        const { container } = render(<CodeViewer source={patch} format="diff" language="ts" label="Change" />);
        expect([...container.querySelectorAll('.is-remove .word-change')].map((mark) => mark.textContent)).toEqual(['3']);
        expect([...container.querySelectorAll('.is-add .word-change')].map((mark) => mark.textContent)).toEqual(['1']);
    });
});

describe('wrapping long lines', () => {
    afterEach(() => setCodeWrap(false));

    it('wraps every code window at once from one Wrap button, remembered in this browser', async () => {
        const user = userEvent.setup();
        const { container } = render(
            <>
                <CodeViewer source="const a = 1;" label="First" />
                <CodeViewer source="const b = 2;" label="Second" />
            </>
        );
        const [first] = screen.getAllByRole('button', { name: 'Wrap' });
        expect(first).toHaveAttribute('aria-pressed', 'false');
        await user.click(first!);
        expect(container.querySelectorAll('.code-viewer.is-wrapped')).toHaveLength(2);
        expect(document.cookie).toContain('planroom%3Acode-wrap=on');
        await user.click(screen.getAllByRole('button', { name: 'Wrap' })[1]!);
        expect(container.querySelectorAll('.code-viewer.is-wrapped')).toHaveLength(0);
    });
});

describe('picking lines by their numbers', () => {
    const patch = '@@ -1,4 +1,4 @@\n one\n-two\n+Two\n three\n four';

    it('picks a line from its number and a range with Shift-click, as selecting its code would', () => {
        const onSelect = vi.fn();
        const { container } = render(<CodeViewer source={patch} format="diff" label="Change" onSelect={onSelect} />);
        const number = (row: number) =>
            defined(container.querySelectorAll('.code-line')[row]?.querySelector('.line-number:not(.is-old)'));
        fireEvent.click(number(3));
        expect(onSelect).toHaveBeenLastCalledWith({ side: 'new', start: 2, end: 2, text: 'Two' }, expect.anything());
        expect(window.getSelection()?.toString()).toBe('Two');
        fireEvent.click(number(5), { shiftKey: true });
        expect(onSelect).toHaveBeenLastCalledWith({ side: 'new', start: 2, end: 4, text: 'Two\nthree\nfour' }, expect.anything());
    });

    it('leaves line numbers plain where lines cannot be picked', () => {
        const { container } = render(<CodeViewer source={patch} format="diff" label="Change" />);
        expect(container.querySelector('.line-number.is-pickable')).toBeNull();
    });
});

describe('as it is now', () => {
    it('keeps the old code a change replaced and a removal on its own, each with the old line it starts at', () => {
        const patch = '@@ -3,5 +3,3 @@\n keep\n-one\n-two\n+One\n-gone\n tail\n';
        expect(nowRows(parsePatch(patch))).toMatchObject([
            { kind: 'context', number: 3 },
            { kind: 'add', number: 4, was: ['one', 'two'], wasAt: 4 },
            { kind: 'gone', text: '1 line removed', gone: ['gone'], oldNumber: 6 },
            { kind: 'context', number: 5 }
        ]);
    });
});

describe('multi-file diffs', () => {
    it('skips the header of every file, not just the first', () => {
        const patch = [
            'diff --git a/a.ts b/a.ts',
            '--- a/a.ts',
            '+++ b/a.ts',
            '@@ -1 +1 @@',
            '-const a = 1;',
            '+const a = 2;',
            'diff --git a/b.ts b/b.ts',
            'index 1a2b3c4..5d6e7f8 100644',
            '--- a/b.ts',
            '+++ b/b.ts',
            '@@ -3,2 +3,2 @@',
            ' const b = 1;',
            '-const c = 1;',
            '+const c = 2;'
        ].join('\n');
        expect(parsePatch(patch).map((line) => [line.kind, line.oldNumber, line.number, line.text])).toEqual([
            ['hunk', undefined, undefined, '@@ -1 +1 @@'],
            ['remove', 1, undefined, 'const a = 1;'],
            ['add', undefined, 1, 'const a = 2;'],
            ['hunk', undefined, undefined, '@@ -3,2 +3,2 @@'],
            ['context', 3, 3, 'const b = 1;'],
            ['remove', 4, undefined, 'const c = 1;'],
            ['add', undefined, 4, 'const c = 2;']
        ]);
    });

    it('keeps a removed line that happens to start with dashes inside a hunk', () => {
        const patch = ['@@ -1,2 +1,1 @@', '--- a divider', ' kept'].join('\n');
        expect(parsePatch(patch).map((line) => [line.kind, line.text])).toEqual([
            ['hunk', '@@ -1,2 +1,1 @@'],
            ['remove', '-- a divider'],
            ['context', 'kept']
        ]);
    });
});

describe('code block', () => {
    it('needs a source for a snippet', () => {
        expect(checkBlockConfig('code', { mode: 'snippet' })).toMatchObject({
            ok: false,
            issues: [{ path: 'source', message: 'a snippet needs a source' }]
        });
    });

    it('shows a snippet in the viewer, highlighted by its lang', () => {
        renderWith(
            storeWith(makeView()),
            <BlockView
                block={{ id: 'c', type: 'code', config: { mode: 'snippet', file: 'src/limiter.ts', lang: 'ts', source: TS } }}
                placement="question"
            />
        );
        const lines = screen.getByRole('group', { name: 'src/limiter.ts' });
        expect(lines.querySelector('.hljs-keyword')).toHaveTextContent('export');
        expect(screen.getByRole('button', { name: 'Fold 7 lines' })).toBeInTheDocument();
    });
});

describe('pasted text', () => {
    it('opens pasted code in the viewer', async () => {
        const user = userEvent.setup();
        render(<Attachments items={[{ kind: 'text', text: TS }]} />);
        await user.click(screen.getByRole('button', { name: 'Pasted text, 10 lines' }));
        const dialog = screen.getByRole('dialog', { name: 'Pasted text' });
        expect(within(dialog).getByRole('group', { name: 'Pasted code' })).toHaveTextContent('return true;');
        expect(within(dialog).getByText('typescript')).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: 'Fold 7 lines' })).toBeInTheDocument();
    });

    it('opens pasted prose as plain text', async () => {
        const user = userEvent.setup();
        render(<Attachments items={[{ kind: 'text', text: PROSE }]} />);
        await user.click(screen.getByRole('button', { name: 'Pasted text, 3 lines' }));
        const dialog = screen.getByRole('dialog', { name: 'Pasted text' });
        expect(within(dialog).queryByRole('group', { name: 'Pasted code' })).toBeNull();
        expect(dialog).toHaveTextContent('page someone');
    });
});

describe('where the old code box floats', () => {
    const at = (top: number) => DOMRect.fromRect({ x: 40, y: top, width: 8, height: 8 });

    it('under its line when there is room', () => {
        expect(oldCodePlace(at(100))).toEqual({ left: 40, maxHeight: 300, top: 112 });
    });

    it('above its line, growing up from it, when there is more room there', () => {
        expect(oldCodePlace(at(window.innerHeight - 100))).toEqual({ left: 40, maxHeight: 300, bottom: 104 });
    });
});
