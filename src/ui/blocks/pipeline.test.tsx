import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { blockCatalog } from '../../shared/blockCatalog';
import { defined, makeView, renderWith, storeWith } from '../../test/harness';
import { BlockView } from './Block';

/** Render a pipeline block with `config` as question context, and return its block element. */
function renderPipeline(config: Record<string, unknown>): HTMLElement {
    renderWith(storeWith(makeView()), <BlockView block={{ id: 'p1', type: 'pipeline', config }} placement="question" />);
    expect(document.querySelector('.block-error')).toBeNull();
    return defined(document.querySelector<HTMLElement>('.pipeline-block'));
}

/** The text of the input line, then of each step's card and data line, in page order. */
function readOrder(block: HTMLElement): string[] {
    return [...block.querySelectorAll('.pipeline-card, .pipeline-data')].map((part) => part.textContent ?? '');
}

describe('the pipeline block', () => {
    it('lists the steps in order as a numbered list, each with its label and what it does', () => {
        const block = renderPipeline(blockCatalog.pipeline.example);
        const steps = within(within(block).getByRole('list')).getAllByRole('listitem');
        expect(steps.map((step) => defined(step.querySelector('.pipeline-label')).textContent)).toEqual([
            'authenticate(req)',
            'limiter.take(key)',
            'handler(req)'
        ]);
        expect(steps[0]).toHaveTextContent('Finds the API key');
        expect(block.querySelectorAll('.pipeline-label.is-code')).toHaveLength(3);
    });

    it('shows the input before the first step and each data shape on the line after its step', () => {
        const block = renderPipeline(blockCatalog.pipeline.example);
        const order = readOrder(block);
        expect(order[0]).toBe('Data in: HTTP request');
        expect(order.indexOf('Data out: req.key')).toBe(order.findIndex((part) => part.startsWith('authenticate(req)')) + 1);
        expect(order.at(-1)).toBe('Data out: Response');
        expect(screen.getByText('{ allowed, remaining }')).toHaveClass('pipeline-shape');
    });

    it('marks a warning beside its data in words with an icon, and a change by a tag in words', () => {
        const block = renderPipeline(blockCatalog.pipeline.example);
        const warn = defined(screen.getByText('Fails open when Redis is down').closest('.pipeline-warn'));
        expect(warn).toHaveTextContent('Warning: Fails open when Redis is down');
        expect(warn.querySelector('svg')).not.toBeNull();
        expect(warn.closest('.pipeline-data')).toHaveTextContent('{ allowed, remaining }');
        const changed = defined(block.querySelector<HTMLElement>('.pipeline-step.is-added'));
        expect(changed).toHaveTextContent('limiter.take(key)');
        expect(within(changed).getByText('New')).toHaveClass('pipeline-change');
    });

    it('reads a changed and a removed step in words, and joins steps that carry no data with a bare line', () => {
        const block = renderPipeline({
            steps: [
                { label: 'Read the rows', change: 'changed' },
                { label: 'Cache the rows', change: 'removed' },
                { label: 'Build the models' }
            ]
        });
        expect(within(block).getByText('Changed')).toBeInTheDocument();
        expect(within(block).getByText('Removed')).toBeInTheDocument();
        expect(block.querySelectorAll('.pipeline-label.is-code')).toHaveLength(0);
        // Two lines join three steps; the last step, with no data, has none after it.
        expect(block.querySelectorAll('.pipeline-data')).toHaveLength(2);
    });

    it('shows markup in a label, a does line and a data shape as text and runs nothing', () => {
        const block = renderPipeline({
            steps: [
                { label: '<img src=x onerror=alert(1)>', does: '<b>bold</b>', out: 'Map<id, Dashboard>' },
                { label: 'next()' }
            ]
        });
        expect(within(block).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
        expect(within(block).getByText('<b>bold</b>')).toBeInTheDocument();
        expect(within(block).getByText('Map<id, Dashboard>')).toBeInTheDocument();
        expect(block.querySelector('img, b')).toBeNull();
    });
});
