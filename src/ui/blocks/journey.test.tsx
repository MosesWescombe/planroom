import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { blockCatalog } from '../../shared/blockCatalog';
import { journeyConfig } from '../../shared/blocks';
import { instance } from '../../test/harness';
import { JourneyBlock, layoutJourney } from './journey';

/** A step with an empty screen, for layouts where only the links matter. */
function step(id: string, links: { next?: string; choices?: { press: string; to: string }[] } = {}) {
    return { id, title: id.toUpperCase(), screen: {}, ...links };
}

/** The columns of a journey's layout, from steps that must pass the schema. */
function columnsOf(steps: ReturnType<typeof step>[]) {
    return layoutJourney(journeyConfig.parse({ steps }).steps).columns;
}

/** The save-refused journey: a refusal dialog of three lines, then a choice that ends in a toast. */
const saveRefused = journeyConfig.parse({
    steps: [
        {
            id: 'edit',
            title: 'Edit template',
            screen: { heading: 'Device template', lines: ['Formatter: v2'], buttons: ['Save'], press: 'Save' },
            next: 'refused'
        },
        {
            id: 'refused',
            title: 'Server refuses: devices unfit',
            screen: {
                dialog: {
                    title: "3 devices can't use this template",
                    lines: ['Sensor 14: no formatter', 'Sensor 22: old firmware', 'Gate 3: wrong region']
                },
                buttons: ['Cancel', 'Save anyway']
            },
            choices: [
                { press: 'Cancel', to: 'cancel' },
                { press: 'Save anyway', to: 'saved' }
            ]
        },
        { id: 'cancel', title: 'Back to editing', screen: { heading: 'Device template', lines: ['Nothing saved'] } },
        { id: 'saved', title: 'Saved', screen: { toast: 'Saved. 3 devices skipped.', heading: 'Device template' } }
    ]
});

describe('layoutJourney', () => {
    it('puts a straight journey one step to a column', () => {
        expect(columnsOf([step('a', { next: 'b' }), step('b', { next: 'c' }), step('c')])).toEqual([['a'], ['b'], ['c']]);
    });

    it('stacks the steps a choice splits into in the next column, in config order, and letters their numbers', () => {
        const steps = journeyConfig.parse({
            steps: [
                step('ask', {
                    choices: [
                        { press: 'Upgrade', to: 'done' },
                        { press: 'Cancel', to: 'stay' }
                    ]
                }),
                step('stay'),
                step('done')
            ]
        }).steps;
        const layout = layoutJourney(steps);
        expect(layout.columns).toEqual([['ask'], ['stay', 'done']]);
        expect(Object.fromEntries(layout.numbers)).toEqual({ ask: '1', stay: '2a', done: '2b' });
        expect(layout.edges).toEqual([
            { from: 'ask', to: 'done', press: 'Upgrade', namesSource: false },
            { from: 'ask', to: 'stay', press: 'Cancel', namesSource: false }
        ]);
    });

    it('puts a step reached from two places in the column after its furthest parent', () => {
        const steps = journeyConfig.parse({
            steps: [
                step('start', {
                    choices: [
                        { press: 'Check', to: 'check' },
                        { press: 'Skip', to: 'end' }
                    ]
                }),
                step('check', { next: 'end' }),
                step('end')
            ]
        }).steps;
        const layout = layoutJourney(steps);
        expect(layout.columns).toEqual([['start'], ['check'], ['end']]);
        // The skip jumps a column, so a stacked journey names where it comes from.
        expect(layout.edges.map((edge) => edge.namesSource)).toEqual([false, true, false]);
    });

    it('starts every step nothing leads to in the first column', () => {
        expect(columnsOf([step('a', { next: 'c' }), step('b', { next: 'c' }), step('c')])).toEqual([['a', 'b'], ['c']]);
    });
});

describe('JourneyBlock', () => {
    it('draws each step with its number, title and screen, in step order', () => {
        render(<JourneyBlock id="j" config={saveRefused} placement="writeup" />);
        const group = screen.getByRole('group', { name: 'Journey of 4 steps' });
        const steps = within(group)
            .getAllByRole('listitem')
            .filter((item) => item.classList.contains('journey-step'));
        expect(steps.map((item) => item.querySelector('.journey-title')?.textContent)).toEqual([
            '1Edit template',
            '2Server refuses: devices unfit',
            '3aBack to editing',
            '3bSaved'
        ]);
        expect(screen.getByText('Formatter: v2')).toBeInTheDocument();
    });

    it('outlines the pressed button and says it was pressed', () => {
        render(<JourneyBlock id="j" config={saveRefused} placement="writeup" />);
        const pressed = screen.getByText('Save', { selector: '.journey-button' });
        expect(pressed).toHaveClass('is-pressed');
        expect(pressed).toHaveTextContent('Save (pressed)');
        expect(screen.getByText('Cancel', { selector: '.journey-button' })).not.toHaveClass('is-pressed');
    });

    it('draws a dialog with its title, lines and buttons, and a toast', () => {
        render(<JourneyBlock id="j" config={saveRefused} placement="writeup" />);
        const dialog = instance(screen.getByText("3 devices can't use this template").closest('.journey-dialog'), HTMLElement);
        expect(
            within(dialog)
                .getAllByRole('listitem')
                .map((item) => item.textContent)
        ).toEqual(['Sensor 14: no formatter', 'Sensor 22: old firmware', 'Gate 3: wrong region', 'Cancel', 'Save anyway']);
        expect(screen.getByText('Saved. 3 devices skipped.', { exact: false })).toHaveClass('journey-toast');
    });

    it('labels each branch of a choice with its button, and says where every step goes', () => {
        render(<JourneyBlock id="j" config={saveRefused} placement="writeup" />);
        expect(screen.getByText('Cancel', { selector: '.journey-via-press' })).toBeInTheDocument();
        expect(screen.getByText('Save anyway', { selector: '.journey-via-press' })).toBeInTheDocument();
        expect(screen.getByText('Then step 2, Server refuses: devices unfit.')).toBeInTheDocument();
        expect(
            screen.getByText('Pressing Cancel goes to step 3a, Back to editing. Pressing Save anyway goes to step 3b, Saved.')
        ).toBeInTheDocument();
    });

    it('shows markup in a config as text', () => {
        const config = journeyConfig.parse({
            steps: [
                step('a', { choices: [{ press: '<b>Go</b>', to: 'b' }] }),
                { id: 'b', title: '<img src=x onerror=alert(1)>', screen: { buttons: ['<b>Go</b>'], press: '<b>Go</b>' } }
            ]
        });
        const { container } = render(<JourneyBlock id="j" config={config} placement="writeup" />);
        expect(screen.getByText('<b>Go</b>', { selector: '.journey-via-press' })).toBeInTheDocument();
        expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
        expect(container.querySelector('b, img')).toBeNull();
    });

    it('renders the catalog example', () => {
        render(<JourneyBlock id="j" config={journeyConfig.parse(blockCatalog.journey.example)} placement="question" />);
        expect(screen.getByText('Choose a plan')).toBeInTheDocument();
    });
});
