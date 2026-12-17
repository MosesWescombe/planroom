import { describe, expect, it } from 'vitest';
import { blockCatalog } from './blockCatalog.js';
import { type BlockType, block, blockTypes, checkBlockConfig, recordId } from './blocks.js';

/** One broken config per type, and the field path its first error must name. */
const broken: Record<BlockType, { config: Record<string, unknown>; path: string }> = {
    text: { config: { body: '' }, path: 'body' },
    callout: { config: { tone: 'decision' }, path: 'title' },
    checklist: { config: { items: [] }, path: 'items' },
    table: { config: { columns: ['A', 'B'], rows: [['a', 'b'], ['only one']] }, path: 'rows[1]' },
    stats: { config: { items: [1, 2, 3, 4, 5].map((n) => ({ label: `L${n}`, value: n })) }, path: 'items' },
    flow: {
        config: {
            nodes: [{ id: 'a', label: 'A' }],
            edges: [
                { from: 'a', to: 'a' },
                { from: 'a', to: 'x' }
            ]
        },
        path: 'edges[1].to'
    },
    rules: { config: { rules: [{ when: 'Always', result: 'Pass', tone: 'great' }] }, path: 'rules[0].tone' },
    pipeline: { config: { steps: [{ label: 'Only one' }] }, path: 'steps' },
    hub: { config: { center: { label: 'limiter.ts' } }, path: 'uses' },
    journey: {
        config: {
            steps: [
                { id: 'a', title: 'A', screen: {}, next: 'b' },
                { id: 'b', title: 'B', screen: {}, next: 'ghost' }
            ]
        },
        path: 'steps[1].next'
    },
    sequence: { config: { actors: ['A', 'B'], messages: [{ from: 5, to: 1, text: 'hi' }] }, path: 'messages[0].from' },
    architecture: {
        config: { groups: [{ label: 'G', nodes: ['a', 'ghost'] }], nodes: [{ id: 'a', label: 'A' }], links: [] },
        path: 'groups[0].nodes[1]'
    },
    state: { config: { initial: 'nowhere', states: ['a'], transitions: [] }, path: 'initial' },
    schema: {
        config: {
            tables: [{ id: 'devices', columns: [{ name: 'id' }] }],
            relations: [{ from: 'devices', fromColumn: 'farm_id', to: 'devices' }]
        },
        path: 'relations[0].fromColumn'
    },
    c4: {
        config: {
            elements: [{ id: 'api', kind: 'container', label: 'API' }],
            boundaries: [{ label: 'Platform', elements: ['api', 'ghost'] }],
            relations: []
        },
        path: 'boundaries[0].elements[1]'
    },
    mindmap: {
        config: {
            label: 'Root',
            children: [
                {
                    label: 'a',
                    children: [{ label: 'b', children: [{ label: 'c', children: [{ label: 'd', children: [{ label: 'e' }] }] }] }]
                }
            ]
        },
        path: 'children[0].children[0].children[0].children[0].children[0]'
    },
    compare: { config: { right: { label: 'After', block: 'flow-1' } }, path: 'left' },
    timeline: { config: { current: 5, steps: [{ label: 'One' }] }, path: 'current' },
    gantt: {
        config: {
            tasks: [
                { id: 'a', label: 'A', duration: 2, after: ['b'] },
                { id: 'b', label: 'B', duration: 1 }
            ]
        },
        path: 'tasks[0].after[0]'
    },
    bar: { config: { series: ['S'], data: [['Free', 1, 2]] }, path: 'data[0]' },
    line: { config: { x: ['a', 'b'], series: [{ name: 'S', values: [1] }] }, path: 'series[0].values' },
    sankey: {
        config: {
            flows: [
                { from: 'A', to: 'B', value: 1 },
                { from: 'B', to: 'A', value: 1 }
            ]
        },
        path: 'flows[1]'
    },
    riskMatrix: { config: { items: [{ label: 'R', likelihood: 4, impact: 1 }] }, path: 'items[0].likelihood' },
    optionMatrix: {
        config: { options: ['A', 'B'], rows: [{ criterion: 'Cost', cells: [1] }], recommended: 5 },
        path: 'rows[0].cells'
    },
    fileTree: { config: { files: [] }, path: 'files' },
    code: { config: { mode: 'excerpt', file: 'src/a.ts' }, path: 'lines' },
    image: { config: { src: 'https://example.com/a.png', alt: 'A' }, path: 'src' },
    mermaid: { config: { source: '' }, path: 'source' },
    intuition: { config: { concept: 'Rate limiting', gist: '' }, path: 'gist' },
    stepThrough: {
        config: {
            diagram: { type: 'flow', config: { nodes: [{ id: 'a', label: 'A' }], edges: [] } },
            steps: [{ caption: 'Start', nodes: ['ghost'] }]
        },
        path: 'steps[0].nodes[0]'
    },
    codeWalk: {
        config: {
            steps: [
                { title: 'Read the cap', file: 'src/send.ts' },
                { title: 'Retry', note: 'Loops.' }
            ]
        },
        path: 'steps[0].lines'
    },
    yourTake: { config: { kind: 'check', question: 'Q?', options: ['a', 'b'], correct: 2 }, path: 'correct' },
    impactMap: {
        config: {
            areas: [
                { id: 'billing', title: 'Billing', summary: 'Reads the count.' },
                { id: 'billing', title: 'Alerts', summary: 'Fire sooner.' }
            ]
        },
        path: 'areas[1].id'
    },
    html: { config: { title: 'Slider', alt: 'A slider', html: '' }, path: 'html' }
};

describe('block catalog', () => {
    it('has the handoff catalog of 18 types, text, the schema, c4, mindmap, gantt and sankey diagrams, rules, pipeline, hub and journey, and the review blocks', () => {
        expect(blockTypes).toHaveLength(34);
        expect(Object.keys(blockCatalog).sort()).toEqual([...blockTypes].sort());
    });

    it.each(blockTypes)('the %s example parses', (type) => {
        const check = checkBlockConfig(type, blockCatalog[type].example);
        expect(check.ok ? [] : check.issues).toEqual([]);
        expect(block.safeParse({ id: 'b1', type, config: blockCatalog[type].example }).success).toBe(true);
    });

    it.each(blockTypes)('a broken %s config fails with a field path', (type) => {
        const check = checkBlockConfig(type, broken[type].config);
        expect(check.ok).toBe(false);
        if (!check.ok) {
            expect(check.reason).toBe('invalid');
            expect(check.issues.map((issue) => issue.path)).toContain(broken[type].path);
        }
    });

    it('flow block with an edge to a missing node reports the edge path', () => {
        const check = checkBlockConfig('flow', broken.flow.config);
        expect(check).toMatchObject({ ok: false, issues: [{ path: 'edges[1].to', message: 'node "x" is not defined' }] });
    });

    it('reports an unknown type rather than guessing', () => {
        expect(checkBlockConfig('sparkline', {})).toMatchObject({ ok: false, reason: 'unknown-type' });
    });

    it('rejects duplicate node ids and a node in two groups', () => {
        const flow = checkBlockConfig('flow', {
            nodes: [
                { id: 'a', label: 'A' },
                { id: 'a', label: 'B' }
            ],
            edges: []
        });
        expect(flow.ok ? [] : flow.issues.map((issue) => issue.path)).toEqual(['nodes[1].id']);
        const arch = checkBlockConfig('architecture', {
            groups: [
                { label: 'One', nodes: ['a'] },
                { label: 'Two', nodes: ['a'] }
            ],
            nodes: [{ id: 'a', label: 'A' }],
            links: []
        });
        expect(arch.ok ? [] : arch.issues.map((issue) => issue.path)).toEqual(['groups[1].nodes[0]']);
    });

    it('keeps markup as a plain string: text is never interpreted by the schema', () => {
        const check = checkBlockConfig('callout', { tone: 'note', body: '<img src=x onerror=alert(1)>' });
        expect(check).toMatchObject({ ok: true, config: { body: '<img src=x onerror=alert(1)>' } });
    });

    it('rejects code excerpts outside the repo', () => {
        const check = checkBlockConfig('code', { mode: 'excerpt', file: '../etc/passwd', lines: '1' });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toContain('file');
    });
});

describe('the diagram and chart schemas', () => {
    it('a gantt task waits only on tasks listed before it, and takes `at` or `after`, never both', () => {
        const check = checkBlockConfig('gantt', {
            tasks: [
                { id: 'a', label: 'A', duration: 1 },
                { id: 'b', label: 'B', duration: 1, at: 2, after: ['a'] },
                { id: 'c', label: 'C', duration: 1, after: ['ghost'] }
            ]
        });
        expect(check.ok ? [] : check.issues).toEqual([
            { path: 'tasks[1].after', message: 'give `at` or `after`, not both' },
            { path: 'tasks[2].after[0]', message: 'task "ghost" is not defined' }
        ]);
    });

    it.each(['2026-02-30', '2026-13-01', '5 Oct'])('a gantt start of "%s" is refused', (start) => {
        const check = checkBlockConfig('gantt', { start, tasks: [{ id: 'a', label: 'A', duration: 1 }] });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['start']);
    });

    it('a sankey refuses a flow back to its own node, a repeated pair, and a flow that closes a longer loop', () => {
        const check = checkBlockConfig('sankey', {
            flows: [
                { from: 'A', to: 'A', value: 1 },
                { from: 'A', to: 'B', value: 1 },
                { from: 'A', to: 'B', value: 2 },
                { from: 'B', to: 'C', value: 1 },
                { from: 'C', to: 'A', value: 1 }
            ]
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['flows[0].to', 'flows[2]', 'flows[4]']);
    });

    it('a journey refuses a loop back to an earlier step, a step that leads to itself, and a press its screen lacks', () => {
        const check = checkBlockConfig('journey', {
            steps: [
                { id: 'a', title: 'A', screen: { buttons: ['Save'], press: 'Cancel' }, next: 'b' },
                {
                    id: 'b',
                    title: 'B',
                    screen: {},
                    choices: [
                        { press: 'Back', to: 'a' },
                        { press: 'Done', to: 'c' }
                    ]
                },
                { id: 'c', title: 'C', screen: {}, next: 'c' }
            ]
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual([
            'steps[0].screen.press',
            'steps[0]',
            'steps[1]',
            'steps[2]'
        ]);
    });

    it('a schema relation names defined tables and, when it names columns, columns those tables have', () => {
        const check = checkBlockConfig('schema', {
            tables: [
                { id: 'readings', columns: [{ name: 'device_id' }, { name: 'device_id' }] },
                { id: 'devices', columns: [{ name: 'id', keys: ['pk'] }] }
            ],
            relations: [
                { from: 'readings', fromColumn: 'device_id', to: 'devices', toColumn: 'uuid' },
                { from: 'readings', to: 'farms' }
            ]
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual([
            'tables[0].columns[1].name',
            'relations[1].to',
            'relations[0].toColumn'
        ]);
    });

    it('a mind map holds at most 80 nodes', () => {
        const leaves = Array.from({ length: 10 }, (_, index) => ({ label: `leaf ${index}` }));
        const check = checkBlockConfig('mindmap', {
            label: 'Root',
            children: Array.from({ length: 8 }, (_, index) => ({ label: `branch ${index}`, children: leaves }))
        });
        expect(check).toMatchObject({ ok: false, issues: [{ path: 'children', message: 'has 89 nodes; at most 80' }] });
    });

    it('an option matrix cell is a score, text, or text with a verdict', () => {
        const check = checkBlockConfig('optionMatrix', {
            options: ['A', 'B'],
            rows: [{ criterion: 'Cost', cells: [4, { text: 'Cheap', verdict: 'great' }] }]
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['rows[0].cells[0]', 'rows[0].cells[1]']);
    });

    it('a compare side needs no label', () => {
        const side = { block: { type: 'flow', config: blockCatalog.flow.example } };
        expect(checkBlockConfig('compare', { left: side, right: side }).ok).toBe(true);
    });

    it('a compare side can be code or an image, inline or by id, but not a chart', () => {
        const code = { label: 'Before', block: { type: 'code', config: { mode: 'snippet', source: 'retry(3)' } } };
        const image = { label: 'After', block: { type: 'image', config: { src: 'asset:after.svg', alt: 'After' } } };
        expect(checkBlockConfig('compare', { left: code, right: image }).ok).toBe(true);
        expect(checkBlockConfig('compare', { left: code, right: { block: 'after-image' } }).ok).toBe(true);
        const chart = { block: { type: 'bar', config: blockCatalog.bar.example } };
        expect(checkBlockConfig('compare', { left: code, right: chart }).ok).toBe(false);
    });

    it('a flow path names defined nodes, each joined to the next by an edge from it', () => {
        const flow = (path: string[]) =>
            checkBlockConfig('flow', {
                nodes: [
                    { id: 's', label: 'Start', shape: 'start' },
                    { id: 'd', label: 'Valid?', shape: 'decision' },
                    { id: 'x', label: 'Refuse', shape: 'end', tone: 'error', detail: '409 conflict' },
                    { id: 'e', label: 'Done', shape: 'end', tone: 'ok', code: true }
                ],
                edges: [
                    { from: 's', to: 'd' },
                    { from: 'd', to: 'x', label: 'no' },
                    { from: 'd', to: 'e', label: 'yes' }
                ],
                path
            });
        expect(flow(['s', 'd', 'e'])).toMatchObject({ ok: true, config: { path: ['s', 'd', 'e'] } });
        // Against an edge's direction, past a missing node, and between nodes no edge joins.
        const check = flow(['d', 's', 'q', 'x', 'e']);
        expect(check.ok ? [] : check.issues).toEqual([
            { path: 'path[1]', message: 'no edge from "d" to "s"; the path follows edges in their direction' },
            { path: 'path[2]', message: 'node "q" is not defined' },
            { path: 'path[4]', message: 'no edge from "x" to "e"; the path follows edges in their direction' }
        ]);
    });

    it('a flow node shape and tone come from their lists', () => {
        const check = checkBlockConfig('flow', {
            nodes: [{ id: 'a', label: 'A', shape: 'circle', tone: 'danger' }],
            edges: []
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['nodes[0].shape', 'nodes[0].tone']);
    });

    it('a step-through lights flow nodes by id and sequence messages by index, never the other', () => {
        const sequence = { type: 'sequence', config: blockCatalog.sequence.example };
        const check = checkBlockConfig('stepThrough', {
            diagram: sequence,
            steps: [
                { caption: 'One', messages: [0, 9] },
                { caption: 'Two', nodes: ['c'] }
            ]
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['steps[0].messages[1]', 'steps[1].nodes']);
    });

    it('a code walk step says something: a note, pseudo code or real code, its file and lines together', () => {
        const check = checkBlockConfig('codeWalk', {
            steps: [
                { title: 'Empty' },
                { title: 'Lines alone', note: 'Reads it.', lines: '4' },
                { title: 'Fine', pseudo: 'retry' }
            ]
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['steps[0].note', 'steps[1].file']);
    });

    it('a predict take with options gives one of them as its answer', () => {
        const check = checkBlockConfig('yourTake', {
            kind: 'predict',
            prompt: 'What happens?',
            options: ['A', 'B'],
            answer: 'C',
            explanation: 'Because.'
        });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['answer']);
    });

    it('a risk take rates all four areas from 1 to 5', () => {
        const ratings = { correctness: 2, performance: 1, security: 6 };
        const check = checkBlockConfig('yourTake', { kind: 'risk', ratings });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path).sort()).toEqual([
            'ratings.maintainability',
            'ratings.security'
        ]);
    });

    it('an image without alt text is refused naming it', () => {
        const check = checkBlockConfig('image', { src: 'asset:retry.svg' });
        expect(check.ok ? [] : check.issues.map((issue) => issue.path)).toEqual(['alt']);
    });
});

describe('record ids', () => {
    it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty'])(
        'rejects "%s", which names an Object.prototype member',
        (id) => {
            expect(recordId.safeParse(id).success).toBe(false);
        }
    );

    it('still accepts ids that only contain such a name', () => {
        expect(recordId.safeParse('constructor-notes').success).toBe(true);
    });
});

describe('checklist item keys', () => {
    it('an explicit item id cannot take the position key of an item without one', () => {
        const check = checkBlockConfig('checklist', { items: [{ id: '1', text: 'A' }, { text: 'B' }] });
        expect(check).toMatchObject({ ok: false, issues: [{ path: 'items[0].id' }] });
    });
});
