import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { questionRecord } from '../test/fixtures';
import { makeView, renderWith, storeWith } from '../test/harness';
import { App } from './App';
import { SidePanel } from './components/SidePanel';
import { shortcutGroups, typing } from './keys';
import { setSendKey } from './sendKey';

describe('the typing guard', () => {
    it('counts fields, selects and editable text as typing, and a dialog unless asked not to', () => {
        render(
            <>
                <input aria-label="field" />
                <div contentEditable="true" suppressContentEditableWarning>
                    <span>inside</span>
                </div>
                <div className="modal">
                    <button type="button">in a dialog</button>
                </div>
                <button type="button">plain</button>
            </>
        );
        expect(typing(screen.getByLabelText('field'))).toBe(true);
        expect(typing(screen.getByText('inside'))).toBe(true);
        expect(typing(screen.getByRole('button', { name: 'in a dialog' }))).toBe(true);
        expect(typing(screen.getByRole('button', { name: 'in a dialog' }), false)).toBe(false);
        expect(typing(screen.getByRole('button', { name: 'plain' }))).toBe(false);
        expect(typing(null)).toBe(false);
    });
});

describe('keyboard shortcuts', () => {
    it('? opens a list of every shortcut that works on the page, and Settings lists them too', () => {
        render(<App store={storeWith(makeView({ questions: [questionRecord('Q-1')] }))} />);
        fireEvent.keyDown(document.body, { key: '?' });
        const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
        expect(within(dialog).getByText('Comment on the selected text')).toBeInTheDocument();
        expect(within(dialog).getByText('⇧↵ to send')).toBeInTheDocument();
        // A plan has no deck or findings, so their keys are not listed.
        expect(within(dialog).queryByRole('region', { name: 'Findings' })).toBeNull();
        fireEvent.keyDown(window, { key: 'Escape' });
        fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
        expect(within(screen.getByRole('dialog', { name: 'Settings' })).getByText('Show these shortcuts')).toBeInTheDocument();
    });

    it('? typed into a field is just a question mark', () => {
        renderWith(storeWith(makeView()), <input aria-label="notes" />);
        render(<App store={storeWith(makeView({ questions: [questionRecord('Q-1')] }))} />);
        fireEvent.keyDown(screen.getByLabelText('notes'), { key: '?' });
        expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
    });

    it('lists the review keys on a review and the drop key on an annotation, with the chosen send key', () => {
        const titles = (kind: 'review' | 'annotate') =>
            shortcutGroups('enter')
                .filter((group) => !group.kinds || group.kinds.includes(kind))
                .map((group) => group.title);
        expect(titles('review')).toEqual(['Anywhere', 'Walkthrough', 'Read-through', 'Findings', 'Full screen diagrams']);
        expect(titles('annotate')).toEqual(['Anywhere', 'Annotate', 'Full screen diagrams']);
        expect(shortcutGroups('enter')[0]?.shortcuts.map((shortcut) => shortcut.keys[0])).toContain('↵ to send · ⇧↵ new line');
    });

    it('the message box shows the send key beside Send, and follows a change to it', () => {
        renderWith(storeWith(makeView()), <SidePanel />);
        const box = within(screen.getByRole('button', { name: 'Send' }).closest('form') ?? document.body);
        expect(box.getByText('⇧↵ to send')).toBeInTheDocument();
        act(() => setSendKey('enter'));
        expect(box.getByText('↵ to send · ⇧↵ new line')).toBeInTheDocument();
        act(() => setSendKey('shift-enter'));
    });
});
