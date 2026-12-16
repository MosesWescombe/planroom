import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commentThread, questionRecord } from '../test/fixtures';
import { makeView, renderWith, storeWith, typeInto } from '../test/harness';
import { App } from './App';
import { openStream, RequestError } from './api';
import { Notices } from './components/Notices';
import { SidePanel } from './components/SidePanel';
import { STALL_MS } from './connection';
import { ViewStore } from './store';
import { describeError, useActions } from './ui';

/** A stand-in EventSource the test drives: it records each one opened, and fails or opens on demand. */
class FakeSource {
    static readonly CLOSED = 2;
    static opened: FakeSource[] = [];
    readyState = 0;
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((event: MessageEvent<string>) => void) | null = null;

    constructor(readonly url: string) {
        FakeSource.opened.push(this);
    }

    close(): void {
        this.readyState = FakeSource.CLOSED;
    }
}

afterEach(() => {
    vi.useRealTimers();
    FakeSource.opened = [];
});

describe('when Planroom stops answering', () => {
    it('says so after 15 seconds without the server, keeps saying what to do, and goes once it is back', () => {
        vi.useFakeTimers();
        const store = storeWith(makeView({ questions: [questionRecord('Q-1')] }));
        render(<App store={store} />);
        act(() => store.setConnection('reconnecting'));
        act(() => vi.advanceTimersByTime(STALL_MS - 1));
        expect(screen.queryByText(/isn't answering/)).toBeNull();
        act(() => vi.advanceTimersByTime(1));
        expect(screen.getByRole('status', { name: "Planroom isn't answering" })).toBeInTheDocument();
        expect(screen.getByText(/Your text is kept/)).toHaveTextContent(
            "Planroom isn't answering. Your text is kept. If the Claude session ended, ask Claude to reopen add-x."
        );
        act(() => store.setConnection('live'));
        expect(screen.queryByText(/isn't answering/)).toBeNull();
    });

    it('says so on the loading screen too, when the first snapshot never comes', () => {
        vi.useFakeTimers();
        render(<App store={new ViewStore()} />);
        expect(screen.getByRole('status')).toHaveTextContent('Connecting to Planroom…');
        act(() => vi.advanceTimersByTime(STALL_MS));
        expect(screen.getByText(/Your text is kept/)).toHaveTextContent('ask Claude to reopen this page.');
    });

    it('disables Send while the page is not live, and keeps what was typed', () => {
        const store = storeWith(makeView({ threads: [commentThread('C-1', 'section:s1')] }));
        renderWith(store, <SidePanel />);
        typeInto(screen.getByLabelText('Message the agent'), 'Still here?');
        expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
        act(() => store.setConnection('reconnecting'));
        expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
        act(() => store.setConnection('live'));
        expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    });

    it('a send the browser could not deliver reads in plain words, not "Failed to fetch"', () => {
        expect(describeError(new TypeError('Failed to fetch'))).toBe(
            "Planroom isn't answering, so that was not sent. Your text is kept: try again in a moment."
        );
        expect(describeError(new TypeError('Load failed'))).toMatch(/^Planroom isn't answering/);
        expect(describeError(new RequestError('bad', 409, [{ path: '', message: 'Q-1 is already open' }]))).toBe(
            'Q-1 is already open'
        );
    });

    it('reopens a stream the browser gave up on, after a growing wait, until the server says it closed', () => {
        vi.useFakeTimers();
        vi.stubGlobal('EventSource', FakeSource);
        const states: string[] = [];
        const stop = openStream({ onMessage: () => undefined, onState: (state) => states.push(state) });
        const first = FakeSource.opened[0];
        if (!first) throw new Error('no stream opened');
        first.readyState = FakeSource.CLOSED;
        first.onerror?.();
        expect(states).toEqual(['reconnecting']);
        act(() => vi.advanceTimersByTime(1000));
        expect(FakeSource.opened).toHaveLength(2);
        FakeSource.opened[1]?.onopen?.();
        expect(states).toEqual(['reconnecting', 'live']);
        FakeSource.opened[1]?.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type: 'closed' }) }));
        expect(states.at(-1)).toBe('closed');
        stop();
    });
});

/** Buttons that raise an error notice and an info notice. */
function Raise() {
    const { notify } = useActions();
    return (
        <>
            <button type="button" onClick={() => notify('Q-1 is already open')}>
                error
            </button>
            <button type="button" onClick={() => notify('Copied', 'info')}>
                info
            </button>
        </>
    );
}

describe('notices', () => {
    it('an error stays until it is dismissed; info goes by itself', () => {
        vi.useFakeTimers();
        renderWith(
            storeWith(makeView()),
            <>
                <Raise />
                <Notices />
            </>
        );
        fireEvent.click(screen.getByRole('button', { name: 'error' }));
        fireEvent.click(screen.getByRole('button', { name: 'info' }));
        act(() => vi.advanceTimersByTime(60_000));
        expect(screen.getByText('Q-1 is already open')).toBeInTheDocument();
        expect(screen.queryByText('Copied')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        expect(screen.queryByText('Q-1 is already open')).toBeNull();
    });
});
