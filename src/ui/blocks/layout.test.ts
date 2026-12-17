import { describe, expect, it } from 'vitest';
import { type BlockConfigs, flowConfig } from '../../shared/blocks';
import { defined } from '../../test/harness';
import { chainOrder, flowGraph, type GraphInput, type Layout, layoutFlow, layoutGraph, wrapChain } from './layout';

/** A flow config as the page receives it, parsed so its defaults are filled in. */
const flow = (config: unknown): BlockConfigs['flow'] => flowConfig.parse(config);

/** The laid-out node with `id`. */
const nodeOf = (layout: Layout, id: string) => defined(layout.nodes.find((node) => node.id === id));

/** A left-to-right chain of `count` nodes, each label `size` characters long, with an edge label on every edge. */
function chain(count: number, size = 18, direction: GraphInput['direction'] = 'LR'): GraphInput {
    const ids = Array.from({ length: count }, (_, index) => `n${index}`);
    return {
        direction,
        nodes: ids.map((id) => ({ id, label: `${id} ${'x'.repeat(size - id.length - 1)}` })),
        edges: ids.slice(1).map((id, index) => ({ from: ids[index]!, to: id, label: 'then' }))
    };
}

describe('flow node shapes', () => {
    const layout = layoutGraph(
        flowGraph(
            flow({
                direction: 'TB',
                nodes: [
                    { id: 's', label: 'issueCredential()', shape: 'start', code: true, detail: 'credentials.ts:42' },
                    { id: 'd', label: 'Has a working credential?', shape: 'decision', emphasis: 'changed' },
                    { id: 'x', label: 'Refuse: conflict', tone: 'error' },
                    { id: 'w', label: 'Retry later', tone: 'warning', emphasis: 'new' },
                    { id: 'db', label: 'credentials', shape: 'store' },
                    { id: 'e', label: 'Return the password', shape: 'end', tone: 'ok' }
                ],
                edges: [
                    { from: 's', to: 'd' },
                    { from: 'd', to: 'x' },
                    { from: 'd', to: 'w' },
                    { from: 'd', to: 'db' },
                    { from: 'db', to: 'e' }
                ]
            })
        )
    );

    it('draws a start and an end as pills, a store as a database, and a check as a decision', () => {
        expect(['s', 'd', 'db', 'e'].map((id) => nodeOf(layout, id).shape)).toEqual(['start', 'decision', 'database', 'end']);
    });

    it('carries the tone as an outcome and puts the words colour alone would say in tags', () => {
        expect(nodeOf(layout, 'x')).toMatchObject({ tone: 'plain', outcome: 'error', tags: ['Error'] });
        expect(nodeOf(layout, 'w')).toMatchObject({ tone: 'new', outcome: 'warning', tags: ['New', 'Warning'] });
        expect(nodeOf(layout, 'd')).toMatchObject({ tone: 'changed', tags: ['Changed'] });
        // An ok outcome says so in its own label, so it takes no tag.
        expect(nodeOf(layout, 'e')).toMatchObject({ outcome: 'ok' });
        expect(nodeOf(layout, 'e').tags).toBeUndefined();
    });

    it('gives the detail line, the tag line and the "?" mark room, and measures a code label in the wider mono font', () => {
        const plain = layoutGraph(flowGraph(flow({ nodes: [{ id: 's', label: 'issueCredential()' }], edges: [] })));
        const start = nodeOf(layout, 's');
        expect(start).toMatchObject({ code: true, detail: ['credentials.ts:42'] });
        expect(start.width).toBeGreaterThan(nodeOf(plain, 's').width);
        expect(start.height).toBeGreaterThan(nodeOf(plain, 's').height);
        const check = layoutGraph(
            flowGraph(flow({ nodes: [{ id: 'd', label: 'Has a working credential?', shape: 'decision' }], edges: [] }))
        );
        const box = layoutGraph(flowGraph(flow({ nodes: [{ id: 'd', label: 'Has a working credential?' }], edges: [] })));
        expect(nodeOf(check, 'd').width).toBe(nodeOf(box, 'd').width + 30);
        expect(nodeOf(check, 'd').height).toBe(nodeOf(box, 'd').height);
    });

    it('traces the path through its nodes and the edges that join each to the next, and keeps it in order', () => {
        const traced = layoutGraph(
            flowGraph(
                flow({
                    nodes: [
                        { id: 'a', label: 'A' },
                        { id: 'b', label: 'B' },
                        { id: 'c', label: 'C' }
                    ],
                    edges: [
                        { from: 'a', to: 'b' },
                        { from: 'b', to: 'c' },
                        { from: 'a', to: 'c' }
                    ],
                    path: ['a', 'b', 'c']
                })
            )
        );
        expect(traced.nodes.map((node) => node.traced)).toEqual([true, true, true]);
        expect(traced.edges.map((edge) => Boolean(edge.traced))).toEqual([true, true, false]);
        expect(traced.path).toEqual(['a', 'b', 'c']);
    });
});

describe('straight chains', () => {
    it('finds the order of a straight chain, whatever order its nodes and edges come in', () => {
        expect(
            chainOrder({
                nodes: [{ id: 'c' }, { id: 'a' }, { id: 'b' }].map((node) => ({ ...node, label: node.id })),
                edges: [
                    { from: 'b', to: 'c' },
                    { from: 'a', to: 'b' }
                ]
            })
        ).toEqual(['a', 'b', 'c']);
    });

    it('is not a chain when a node branches, two edges meet, it loops, or it falls in two pieces', () => {
        const nodes = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id }));
        const of = (pairs: string[]) => chainOrder({ nodes, edges: pairs.map((pair) => ({ from: pair[0]!, to: pair[1]! })) });
        expect(of(['ab', 'ac', 'cd'])).toBeUndefined();
        expect(of(['ac', 'bc', 'cd'])).toBeUndefined();
        expect(of(['ab', 'bc', 'ca'])).toBeUndefined();
        expect(of(['ab', 'cd', 'dc'])).toBeUndefined();
        expect(of(['ab', 'bc'])).toBeUndefined();
        expect(chainOrder({ nodes: [{ id: 'a', label: 'a' }], edges: [] })).toBeUndefined();
    });

    it('wraps a chain wider than its room onto rows that fit, read left to right, as even as they go', () => {
        const input = chain(7);
        const wide = layoutGraph(input);
        const wrapped = layoutFlow(input, 900);
        expect(wide.width).toBeGreaterThan(900);
        expect(wrapped.width).toBeLessThanOrEqual(900);
        const rows = [...new Set(wrapped.nodes.map((node) => node.y))];
        expect(rows).toHaveLength(2);
        const perRow = rows.map((y) => wrapped.nodes.filter((node) => node.y === y).map((node) => node.id));
        expect(perRow).toEqual([
            ['n0', 'n1', 'n2', 'n3'],
            ['n4', 'n5', 'n6']
        ]);
        for (const row of perRow) {
            const xs = row.map((id) => nodeOf(wrapped, id).x);
            expect(xs).toEqual([...xs].sort((a, b) => a - b));
        }
        // Every edge keeps its label, and the one that turns the corner runs down from n3 into n4.
        expect(wrapped.edges.map((edge) => edge.label)).toEqual(Array(6).fill('then'));
        const corner = defined(wrapped.edges.find((edge) => edge.from === 'n3'));
        expect(defined(corner.points[0]).y).toBe(nodeOf(wrapped, 'n3').y + nodeOf(wrapped, 'n3').height / 2);
        expect(defined(corner.points.at(-1)).y).toBe(nodeOf(wrapped, 'n4').y - nodeOf(wrapped, 'n4').height / 2);
    });

    it('reads each row from the right for a right-to-left chain', () => {
        const wrapped = defined(wrapChain(chain(7, 18, 'RL'), 640));
        expect(nodeOf(wrapped, 'n0').x).toBeGreaterThan(nodeOf(wrapped, 'n1').x);
        expect(nodeOf(wrapped, 'n0').y).toBeLessThan(nodeOf(wrapped, 'n6').y);
    });

    it('leaves a chain that fits, an unmeasured room, a top-to-bottom chain and a branching flow as dagre lays them', () => {
        const input = chain(7);
        expect(layoutFlow(input, 5000)).toEqual(layoutGraph(input));
        expect(layoutFlow(input)).toEqual(layoutGraph(input));
        expect(wrapChain(chain(7, 18, 'TB'), 300)).toBeUndefined();
        const branching = { ...input, edges: [...input.edges.slice(0, -1), { from: 'n0', to: 'n6' }] };
        expect(layoutFlow(branching, 300)).toEqual(layoutGraph(branching));
    });

    it('is the same layout every time for the same chain and room', () => {
        expect(layoutFlow(chain(9), 500)).toEqual(layoutFlow(chain(9), 500));
    });
});
