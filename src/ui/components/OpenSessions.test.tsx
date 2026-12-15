import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { annotateRecord } from '../../shared/annotate';
import { type ReviewTarget, targetKey } from '../../shared/review';
import type { OpenSession } from '../../shared/view';
import { makeView, renderWith, storeWith } from '../../test/harness';
import { SameChangeLink } from './OpenSessions';
import { Rail } from './Rail';

const PR: ReviewTarget = { kind: 'pr', host: 'bitbucket', workspace: 'acme', repo: 'api', number: 412 };

/** Answer `api/sessions` with `sessions` and `api/plans` with no plans, and every other request with nothing. */
function stubSessions(sessions: OpenSession[]): void {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            if (url === 'api/sessions') return new Response(JSON.stringify({ sessions }), { status: 200 });
            if (url === 'api/plans') return new Response(JSON.stringify({ plans: [], elsewhere: [], readOnly: false }));
            return new Response('{}', { status: 404 });
        })
    );
}

/** `element` on an annotation of PR 412: by default its rail, as its page draws it. */
function renderAnnotation(element: ReactElement = <Rail>{null}</Rail>): void {
    const annotate = annotateRecord.parse({
        target: PR,
        title: 'Cap retries',
        snapshots: [{ n: 1, commit: 'c', base: 'b', files: [], reason: 'started', at: 'x' }]
    });
    renderWith(storeWith(makeView({ patch: { kind: 'annotate', changeId: 'pr-412', title: 'Cap retries', annotate } })), element);
}

const REVIEW: OpenSession = {
    kind: 'review',
    id: 'pr-412',
    title: 'Cap retries',
    url: 'http://127.0.0.1:4000/review/',
    on: targetKey(PR),
    startedAt: '2026-12-02T00:00:00.000Z'
};
const ASK: OpenSession = {
    kind: 'ask',
    id: 'retry-questions',
    title: 'Retry questions',
    url: 'http://127.0.0.1:4001/ask/',
    startedAt: '2026-12-01T00:00:00.000Z'
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('the pages other sessions have open', () => {
    it("links an annotation to the open review of the same pull request, and not to another one's", async () => {
        stubSessions([{ ...REVIEW, id: 'pr-9', on: 'pr:bitbucket/acme//api/9', url: 'http://127.0.0.1:4002/other/' }, REVIEW]);
        renderAnnotation(<SameChangeLink />);
        const link = await screen.findByRole('link', { name: 'A review of this change is open' });
        expect(link).toHaveAttribute('href', 'http://127.0.0.1:4000/review/');
        expect(link).toHaveAttribute('target', '_blank');
    });

    it('shows no link while no review of the same change is open', async () => {
        stubSessions([ASK]);
        renderAnnotation(
            <>
                <SameChangeLink />
                <Rail>{null}</Rail>
            </>
        );
        await userEvent.click(screen.getByRole('button', { name: 'Other open pages: pr-412' }));
        await screen.findByRole('link', { name: /Retry questions/ });
        expect(screen.queryByRole('link', { name: /this change is open/ })).not.toBeInTheDocument();
    });

    it("lists every other open page from the page's id, each opening in a new tab", async () => {
        stubSessions([REVIEW, ASK]);
        renderAnnotation();
        await userEvent.click(screen.getByRole('button', { name: 'Other open pages: pr-412' }));
        const dialog = await screen.findByRole('dialog', { name: 'Open in this repo' });
        const review = await within(dialog).findByRole('link', { name: /Cap retries/ });
        expect(review).toHaveAttribute('href', 'http://127.0.0.1:4000/review/');
        expect(review).toHaveTextContent('Review');
        expect(within(dialog).getByRole('link', { name: /Retry questions/ })).toHaveTextContent('Questions');
    });

    it('says so when no other page is open', async () => {
        stubSessions([]);
        renderAnnotation();
        await userEvent.click(screen.getByRole('button', { name: 'Other open pages: pr-412' }));
        expect(await screen.findByText('No other Planroom page is open in this repo.')).toBeInTheDocument();
    });

    it("lists a plan's other open pages under its plans, leaving out the open plans the list already has", async () => {
        stubSessions([REVIEW, { ...ASK, kind: 'plan', id: 'add-y', title: 'Add Y' }]);
        renderWith(storeWith(makeView()), <Rail>{null}</Rail>);
        await userEvent.click(screen.getByRole('button', { name: 'Switch plan: add-x' }));
        const also = await screen.findByRole('region', { name: 'Also open in this repo' });
        expect(within(also).getByRole('link', { name: /Cap retries/ })).toHaveAttribute('href', REVIEW.url);
        expect(within(also).queryByRole('link', { name: /Add Y/ })).not.toBeInTheDocument();
    });
});
