import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { blockCatalog } from '../../shared/blockCatalog';
import { hubConfig } from '../../shared/blocks';
import { breakCode, HubBlock } from './hub';

/** Render a hub from a config as an agent writes it, defaults filled in by the schema. */
function renderHub(config: unknown) {
    return render(<HubBlock id="h1" config={hubConfig.parse(config)} placement="writeup" />);
}

/** The labels of the cards in the list named `heading`. */
function labels(heading: string): string[] {
    return within(screen.getByRole('list', { name: heading }))
        .getAllByRole('listitem')
        .map((item) => item.querySelector('.hub-label')?.textContent ?? '');
}

describe('the hub block', () => {
    afterEach(cleanup);

    it('shows what uses the centre and what it uses, each side a list named by its heading', () => {
        renderHub(blockCatalog.hub.example);
        expect(screen.getByText('limiter.ts')).toHaveClass('is-code');
        expect(screen.getByText('Token bucket per key')).toBeInTheDocument();
        expect(labels('Used by')).toEqual(['gateway/proxy.ts', 'admin/keys.ts']);
        expect(labels('Uses')).toEqual(['Redis', 'plans.ts']);
        expect(screen.getByText('every request')).toBeInTheDocument();
        expect(screen.getByText('Redis')).not.toHaveClass('is-code');
    });

    it('breaks code names between camelCase humps and after path separators, never inside a word', () => {
        const parts = (name: string) => breakCode(name).filter((part) => typeof part === 'string');
        expect(parts('notifyRolloutPaused')).toEqual(['notify', 'Rollout', 'Paused']);
        expect(parts('support/index.ts')).toEqual(['support/', 'index.', 'ts']);
        expect(parts('getHTTP2Client(id)')).toEqual(['get', 'HTTP2', 'Client(', 'id)']);
    });

    it('takes renamed headings for both sides', () => {
        renderHub({
            center: { label: 'support/index.ts' },
            usedBy: [{ label: 'failPreparation' }],
            uses: [{ label: 'notifyPreparationFailed' }],
            usedByLabel: 'Imported by',
            usesLabel: 'Re-exports'
        });
        expect(labels('Imported by')).toEqual(['failPreparation']);
        expect(labels('Re-exports')).toEqual(['notifyPreparationFailed']);
        expect(screen.queryByText('Used by')).toBeNull();
    });

    it('leaves out a side with no neighbours, heading and all', () => {
        const { container } = renderHub({ center: { label: 'plans.ts' }, uses: [{ label: 'Postgres' }] });
        expect(screen.getAllByRole('list')).toHaveLength(1);
        expect(screen.queryByText('Used by')).toBeNull();
        expect(container.querySelector('.hub')).not.toHaveClass('has-users');
        expect(container.querySelector('.hub')).toHaveClass('has-uses');
    });

    it('marks what the change does to a neighbour in words', () => {
        renderHub({
            center: { label: 'limiter.ts' },
            usedBy: [
                { label: 'proxy.ts', change: 'added' },
                { label: 'keys.ts', change: 'changed' }
            ],
            uses: [{ label: 'memcache', change: 'removed' }, { label: 'Redis' }]
        });
        const mark = (label: string) => screen.getByText(label).closest('li')?.querySelector('.hub-change')?.textContent;
        expect(mark('proxy.ts')).toBe('New');
        expect(mark('keys.ts')).toBe('Changed');
        expect(mark('memcache')).toBe('Removed');
        expect(mark('Redis')).toBeUndefined();
        expect(screen.getByText('memcache').closest('li')).toHaveClass('is-removed');
    });

    it('shows markup in a label or note as text and runs nothing', () => {
        renderHub({
            center: { label: '<b>core</b>', detail: '<script>x</script>' },
            usedBy: [{ label: '<img src=x onerror=alert(1)>', note: '<i>note</i>' }]
        });
        expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
        expect(screen.getByText('<b>core</b>')).toBeInTheDocument();
        expect(screen.getByText('<i>note</i>')).toBeInTheDocument();
        expect(document.querySelector('img, b, i, script')).toBeNull();
    });
});
