import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { type CardPart, type PitchCard, pitchCard } from '../../shared/pitch';
import { exampleCard } from '../../shared/pitchCatalog';
import type { View } from '../../shared/view';
import { commentThread, NOW } from '../../test/fixtures';
import { defined, editorOf, instance, makeView, posted, storeWith, stubFetch } from '../../test/harness';
import { App } from '../App';
import type { ViewStore } from '../store';

/** The example card with two blocks and no evidence number, so it fits every layout but the scorecard. */
const card: PitchCard = pitchCard.parse({ ...exampleCard, blocks: (exampleCard.blocks ?? []).slice(0, 2) });

/** The parts the server marks on the drawn card: the ask across the bottom, inside the card's margin. */
const PARTS: CardPart[] = [
    { id: 'title', label: 'the title', box: { x: 0.05, y: 0.05, width: 0.9, height: 0.1 } },
    { id: 'ask', label: 'the ask', box: { x: 0.05, y: 0.8, width: 0.9, height: 0.15 } }
];

/** A pin comment thread on the card at a spot. */
function pinThread(id: string, x: number, y: number, at = NOW) {
    return commentThread(id, 'card', {
        anchor: { target: 'card', pin: { x, y } },
        intent: 'question',
        messages: [{ id: `${id}.1`, author: 'user', text: `Comment ${id}`, at }],
        createdAt: at
    });
}

/** Page events post as usual; the card's drawing answers with its version and parts, and its PNG with bytes. */
function stubCard(version = 1): void {
    stubFetch();
    const events = fetch;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            if (url === 'api/card') return new Response(JSON.stringify({ version, width: 960, height: 600, parts: PARTS }));
            if (url.startsWith('api/card.png')) return new Response(new Blob(['PNG'], { type: 'image/png' }));
            return events(url, init);
        })
    );
}

/** A pitch with the card and any pins, rendered as the page renders it. Returns the store, to patch. */
function renderPitch(extra: Partial<View> = {}, threads = [pinThread('C-1', 0.5, 0.5)]): ViewStore {
    const view = makeView(
        { threads, patch: { kind: 'pitch', changeId: 'split-app-css', title: card.title, pitch: { card, version: 1 } } },
        extra
    );
    const store = storeWith(view);
    render(<App store={store} />);
    return store;
}

/** The card picture, laid out 960 by 600 at the page's top left, as jsdom does no layout. */
function cardImage(): HTMLImageElement {
    const image = instance(screen.getByRole('img', { name: /The pitch card/ }), HTMLImageElement);
    vi.spyOn(image, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 960, 600));
    return image;
}

describe('a pitch page', () => {
    it('shows the card as its PNG, with no phases, and a way to end the pitch', () => {
        stubCard();
        renderPitch();
        expect(screen.getByRole('heading', { name: card.title })).toBeInTheDocument();
        expect(cardImage().getAttribute('src')).toBe('api/card.png?v=1');
        expect(screen.queryByRole('navigation', { name: 'Planning phases' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'End session…' })).toBeInTheDocument();
    });

    it('keeps the card a light picture in dark mode', () => {
        stubCard();
        document.documentElement.dataset.theme = 'dark';
        renderPitch();
        // The card is the drawn PNG, never page markup that would take the theme's colours.
        expect(cardImage().tagName).toBe('IMG');
        expect(document.querySelector('.pitch-frame svg')).toBeNull();
        delete document.documentElement.dataset.theme;
    });
});

describe('pins on the card', () => {
    it('drops the next pin where the user clicks, naming the part under it, and sends the comment', async () => {
        stubCard();
        renderPitch();
        await act(async () => undefined);
        fireEvent.click(cardImage(), { clientX: 480, clientY: 540 });
        const composer = screen.getByRole('dialog', { name: 'Comment' });
        expect(within(composer).getByText('Pin 2 on the ask')).toBeInTheDocument();
        act(() => editorOf(within(composer).getByRole('textbox')).dispatch({ changes: { from: 0, insert: 'the ask is wrong' } }));
        await userEvent.click(within(composer).getByRole('button', { name: 'Send' }));
        expect(posted).toEqual([
            {
                type: 'comment.create',
                anchor: { target: 'card', pin: { x: 0.5, y: 0.9 } },
                intent: 'question',
                text: 'the ask is wrong'
            }
        ]);
    });

    it('a pin on the margin names the card', async () => {
        stubCard();
        renderPitch();
        await act(async () => undefined);
        fireEvent.click(cardImage(), { clientX: 4, clientY: 300 });
        expect(screen.getByText('Pin 2 on the card')).toBeInTheDocument();
    });

    it('a pin on the card, or in the rail, opens its thread in a dialog', async () => {
        stubCard();
        renderPitch();
        await userEvent.click(screen.getByRole('button', { name: 'Pin 1: open its comment' }));
        const dialog = screen.getByRole('dialog', { name: 'Pin 1 on the card' });
        expect(within(dialog).getByText('Comment C-1')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
        expect(screen.queryByRole('dialog', { name: 'Pin 1 on the card' })).not.toBeInTheDocument();

        await userEvent.click(
            within(screen.getByRole('navigation', { name: 'Pins' })).getByRole('button', { name: 'Comment C-1' })
        );
        expect(screen.getByRole('dialog', { name: 'Pin 1 on the card' })).toBeInTheDocument();
    });
});

describe('while the agent redraws the card', () => {
    it('a layout pick says the agent is redrawing while it works, and stops saying so when it finishes', async () => {
        stubCard();
        const store = renderPitch();
        expect(screen.queryByText('Agent is redrawing…')).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Before and after' }));
        // Not before the agent picks the change up: an agent that is away never leaves it on screen.
        expect(screen.queryByText('Agent is redrawing…')).not.toBeInTheDocument();
        act(() => store.apply([{ field: 'agent', value: { mode: 'push', working: true, queued: 0 } }]));
        expect(screen.getByText('Agent is redrawing…')).toHaveAttribute('role', 'status');
        act(() => store.apply([{ field: 'agent', value: { mode: 'waiting', queued: 0 } }]));
        expect(screen.queryByText('Agent is redrawing…')).not.toBeInTheDocument();
    });

    it('a new pin says it too, but the agent working on its own does not', () => {
        stubCard();
        const store = renderPitch();
        act(() => store.apply([{ field: 'agent', value: { mode: 'push', working: true, queued: 0 } }]));
        expect(screen.queryByText('Agent is redrawing…')).not.toBeInTheDocument();
        act(() => store.apply([{ field: 'threads', id: 'C-2', value: pinThread('C-2', 0.2, 0.2, '2026-12-14T10:00:00.000Z') }]));
        expect(screen.getByText('Agent is redrawing…')).toBeInTheDocument();
    });
});

describe('the layout buttons', () => {
    it('picks a layout that fits, and greys out one that is missing a part with what it needs', async () => {
        stubCard();
        renderPitch();
        expect(screen.getByRole('button', { name: 'Brief' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'Scorecard' })).toBeDisabled();
        expect(screen.getByText(/Needs one evidence number/)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Before and after' }));
        expect(posted).toEqual([{ type: 'layout.pick', layout: 'beforeAfter' }]);
    });

    it('Fill it asks the agent, and the card redraws when the agent sends the missing part', async () => {
        stubCard();
        const store = renderPitch();
        await userEvent.click(screen.getByRole('button', { name: 'Fill it: Scorecard' }));
        expect(posted).toEqual([{ type: 'layout.fill', layout: 'scorecard' }]);
        expect(screen.getByText(/Asked the agent/)).toBeInTheDocument();

        const filled = { ...card, layout: 'scorecard' as const, evidence: { value: '8,506', label: 'lines in app.css' } };
        act(() => store.apply([{ field: 'pitch', value: { card: filled, version: 2 } }]));
        expect(screen.getByRole('button', { name: 'Scorecard' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByText(/Asked the agent/)).not.toBeInTheDocument();
        expect(cardImage().getAttribute('src')).toBe('api/card.png?v=2');
    });

    it('with a card written for every layout, greys none out and says how many blocks a layout leaves out', () => {
        stubCard();
        const store = renderPitch();
        const full = pitchCard.parse({ ...exampleCard, evidence: { value: '8,506', label: 'lines in app.css' } });
        act(() => store.apply([{ field: 'pitch', value: { card: full, version: 2 } }]));
        for (const name of ['Brief', 'Before and after', 'Scorecard', 'Banner'])
            expect(screen.getByRole('button', { name })).toBeEnabled();
        expect(screen.queryByRole('button', { name: /Fill it/ })).not.toBeInTheDocument();
        expect(screen.getAllByText(`Shows 2 of ${full.blocks.length} blocks`)).toHaveLength(2);
        expect(screen.getByText(`Shows 0 of ${full.blocks.length} blocks`)).toBeInTheDocument();
    });
});

describe('Copy and Download', () => {
    it('Copy puts the PNG on the clipboard and files the card', async () => {
        stubCard();
        const write = vi.fn(async () => undefined);
        vi.stubGlobal('navigator', { ...navigator, clipboard: { write } });
        vi.stubGlobal(
            'ClipboardItem',
            class {
                constructor(readonly items: Record<string, Promise<Blob>>) {}
            }
        );
        renderPitch();
        await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
        expect(write).toHaveBeenCalledTimes(1);
        expect(posted).toEqual([{ type: 'card.export', how: 'copy' }]);
        expect(screen.getByText(/Copied\. Paste it into the ticket\./)).toBeInTheDocument();
    });

    it('a copy the browser refuses files nothing and points to Download', async () => {
        stubCard();
        vi.stubGlobal('navigator', {
            ...navigator,
            clipboard: { write: vi.fn(async () => Promise.reject(new Error('denied'))) }
        });
        vi.stubGlobal(
            'ClipboardItem',
            class {
                constructor(readonly items: Record<string, Promise<Blob>>) {}
            }
        );
        renderPitch();
        await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
        expect(await screen.findByText('The browser would not copy the card: use Download instead.')).toBeInTheDocument();
        expect(posted).toEqual([]);
    });

    it('Download saves the PNG under the pitch id and files the card, and the page says where it went', async () => {
        stubCard();
        renderPitch({ filedOn: '2026-12-14' });
        const link = screen.getByRole('link', { name: 'Download' });
        expect(link).toHaveAttribute('href', 'api/card.png?v=1');
        expect(link).toHaveAttribute('download', 'split-app-css.png');
        link.addEventListener('click', (event) => event.preventDefault());
        await userEvent.click(link);
        expect(posted).toEqual([{ type: 'card.export', how: 'download' }]);
        expect(screen.getByText(/Filed in ~\/Planroom on 14 Dec 2026/)).toBeInTheDocument();
    });

    it('once the user ends the pitch, the card is read-only', () => {
        stubCard();
        renderPitch({ phases: { ...makeView().phases, ended: { how: 'finished', at: NOW } } });
        expect(screen.getByText(/You ended this pitch/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled();
        expect(screen.queryByRole('button', { name: /Fill it/ })).not.toBeInTheDocument();
        expect(defined(document.querySelector('.pitch-card')).classList.contains('is-pinnable')).toBe(false);
    });
});
