import type { BlockType } from './blocks.js';

/** One catalog entry: what the block is for and a config that renders it, taken from the handoff's block catalog. */
export interface CatalogEntry {
    title: string;
    /** When to reach for this block. */
    use: string;
    /** Field notes the schema alone does not make obvious. */
    notes?: string[];
    example: Record<string, unknown>;
}

/** The catalog, in the order the handoff presents it. Every example must parse against its type's schema. */
export const blockCatalog: Record<BlockType, CatalogEntry> = {
    text: {
        title: 'Text',
        use: 'Prose: a paragraph, a bullet list, a short summary. The only block that carries free text.',
        notes: [
            'A markdown subset: paragraphs, `-` and `1.` lists, **bold**, *italic*, `inline code` and links. HTML is shown as literal text.',
            'Mention question ids (`Q-12`) in the text and the page links them.'
        ],
        example: {
            body: '- A new **limiter middleware** checks a per-key token bucket in Redis before any handler runs.\n- Over-limit calls get `429 rate_limited` with `Retry-After`.\n- If Redis is unreachable we **fail open** and page on-call (Q-12).'
        }
    },
    callout: {
        title: 'Callout',
        use: 'A decision, assumption, note or risk worth pulling out. A write-up `assumption` callout gets Confirm and Correct buttons and counts against the submit gate until confirmed.',
        notes: ['tone: note | decision | assumption | risk', 'Put the question ids it came from in the envelope `refs`.'],
        example: { tone: 'decision', title: 'Fail open on timeout', body: 'Availability wins over strictness.' }
    },
    checklist: {
        title: 'Checklist',
        use: 'Acceptance criteria or agreements. With `interactive: true` the user ticks items and every tick reaches you.',
        notes: ['Give items a stable `id` if you will reorder them; ticks are stored by id, or by position without one.'],
        example: {
            interactive: true,
            items: [
                { text: '429 has Retry-After', done: true },
                { text: 'Fail-open metric', done: true },
                { text: 'Per-IP on anon routes' }
            ]
        }
    },
    table: {
        title: 'Table',
        use: 'Mappings, inventories, figures: anything row-shaped. The user can sort by any column. Compare options with `optionMatrix` instead, and never write a decisions table: the page lists the decisions itself.',
        notes: [
            'Every row has one cell per column. A cell is a string, a number, `null` or a badge.',
            'A string cell takes inline markdown: **bold**, *italic*, `inline code` and links. Block syntax stays literal, so `> 5 ms` or `1. Draft` reads as written.',
            'A badge cell is `{ "text": "To confirm", "tone": "attention" }`. tone: neutral | accent | attention. Use it for a status or verdict column.',
            '`refColumn` names the column holding question ids, which render as links.'
        ],
        example: {
            columns: ['Plan', 'Sustained', 'Burst', 'From'],
            rows: [
                ['Free', '60 / min', 60, 'Q-08'],
                ['Team', '600 / min', 300, 'Q-08'],
                ['Business', '3,000 / min', { text: 'To confirm', tone: 'attention' }, 'Q-10']
            ],
            refColumn: 3
        }
    },
    stats: {
        title: 'Stat tiles',
        use: 'One to four headline numbers. No decoration.',
        notes: ['tone: neutral | accent | attention'],
        example: {
            items: [
                { label: 'Requirements', value: 3 },
                { label: 'Tasks', value: 12 },
                { label: 'To confirm', value: 2, tone: 'attention' }
            ]
        }
    },
    flow: {
        title: 'Flow',
        use: 'A graph with real branches and joins, once no other diagram fits: ordered checks are `rules`, a straight chain is a `pipeline`, what uses a thing is a `hub`, screens a person clicks through are a `journey`. You give nodes and edges; the page lays them out. A flow needs at least three boxes and highlights at most two; the server refuses others.',
        notes: [
            'direction: LR | RL | TB | BT. A long straight LR or RL chain wraps onto more rows to fit the page.',
            '`shape`: box (default) | decision (a check, marked "?") | start | end (pills) | store (a database).',
            '`tone` on an outcome: neutral (default) | ok | error | warning. Error and warning nodes also carry the word.',
            '`detail`: a short muted second line, such as a file and line. `code: true` sets the label in the mono font.',
            'A node with `emphasis: "new"` is painted in the accent style, `"changed"` gets an accent outline; both carry the word. Use it for the part the decision hinges on.',
            '`path`: node ids to trace, each joined to the next by an edge from it. The path draws in the accent and the rest fades.',
            'An edge with `style: "dashed"` is a fallback path; label it.'
        ],
        example: {
            direction: 'LR',
            nodes: [
                { id: 'c', label: 'Client' },
                { id: 'l', label: 'Limiter', emphasis: 'new' },
                { id: 'h', label: 'Handler' }
            ],
            edges: [
                { from: 'c', to: 'l' },
                { from: 'l', to: 'h', label: 'has tokens' }
            ]
        }
    },
    rules: {
        title: 'Rules',
        use: 'Checks run in order, where the first that matches decides the result: guard clauses, an if / else-if chain, which banner or status shows. Use it instead of a flow of yes/no diamonds or a chain of "else" arrows.',
        notes: [
            'Each rule has `when` (the condition in words), an optional `code` for the condition as code, and `result` (what happens). The page numbers the rules and says the first match wins.',
            '`tone` on a result: neutral | ok | error | warning. `change: "added" | "changed" | "removed"` marks what the change does to a rule.',
            '`otherwise` is the result when no rule matches. `always` is a step every path ends in, such as "Return the password once".'
        ],
        example: {
            subject: 'What the limiter does with a request',
            rules: [
                { when: 'The key is on the allow list', code: 'allowList.has(key)', result: 'Pass through', tone: 'ok' },
                {
                    when: 'Redis does not answer in 50 ms',
                    result: 'Fail open and page on-call',
                    tone: 'warning',
                    change: 'added'
                },
                { when: 'The bucket is empty', code: 'tokens === 0', result: '429 rate_limited', tone: 'error' }
            ],
            otherwise: { result: 'Take a token and pass', tone: 'ok' },
            always: { result: 'Set the RateLimit headers' }
        }
    },
    pipeline: {
        title: 'Pipeline',
        use: 'A straight chain of steps, top to bottom, where what matters is the data after each step: a request through its middleware, a data job, a build. Use it instead of a flow whose boxes form one line.',
        notes: [
            'A step has a `label`, with `code: true` to draw it in code type, and an optional `does` line. `out` is the data after the step; `input` is the data before the first.',
            '`warn` flags a trap at a step, such as a value that can go missing. `change: "added" | "changed" | "removed"` marks what the change does to a step.'
        ],
        example: {
            input: 'HTTP request',
            steps: [
                { label: 'authenticate(req)', code: true, does: 'Finds the API key', out: 'req.key' },
                {
                    label: 'limiter.take(key)',
                    code: true,
                    does: "Takes a token from the key's bucket",
                    out: '{ allowed, remaining }',
                    change: 'added',
                    warn: 'Fails open when Redis is down'
                },
                { label: 'handler(req)', code: true, does: 'Runs the route', out: 'Response' }
            ]
        }
    },
    hub: {
        title: 'Hub',
        use: 'One thing at the centre, with what uses it on one side and what it uses on the other: who imports a module or package, what a re-export or shared helper points at. Use it instead of a flow of arrows that all meet in one box.',
        notes: [
            '`center` has a `label` and an optional `detail`. `usedBy` and `uses` list its neighbours, each with an optional `note`; give at least one.',
            '`code: true` draws a label in code type. `change: "added" | "changed" | "removed"` marks what the change does to a neighbour. `usedByLabel` and `usesLabel` rename the sides.'
        ],
        example: {
            center: { label: 'limiter.ts', detail: 'Token bucket per key', code: true },
            usedBy: [
                { label: 'gateway/proxy.ts', code: true, note: 'every request', change: 'added' },
                { label: 'admin/keys.ts', code: true, note: 'resets a bucket' }
            ],
            uses: [
                { label: 'Redis', note: 'Lua script' },
                { label: 'plans.ts', code: true, note: 'limit per plan' }
            ]
        }
    },
    journey: {
        title: 'Journey',
        use: 'What a person sees and clicks, screen by screen: a sign-up, a save that can be refused, a settings change. Each step draws a small wireframe with the pressed button outlined. Use it instead of a flow of boxes such as "Modal opens".',
        notes: [
            'A step has an `id`, a `title` and a `screen`: an optional `heading`, up to four `lines`, a `dialog` with a `title` and `lines`, a `toast`, and `buttons`. `press` outlines the button the person presses; it must be one of `buttons`. With a `dialog`, the buttons show inside it.',
            "A step moves on with `next`, or splits with `choices`, each a `press` and the step it goes `to`. A journey only moves forward: describe a return in a step's title rather than linking back."
        ],
        example: {
            steps: [
                {
                    id: 'keys',
                    title: 'Open API keys',
                    screen: { heading: 'API keys', lines: ['Production key'], buttons: ['Raise limit'], press: 'Raise limit' },
                    next: 'ask'
                },
                {
                    id: 'ask',
                    title: 'Choose a plan',
                    screen: {
                        dialog: { title: 'Raise your limit', lines: ['Team: 600 a minute', 'Business: 3,000 a minute'] },
                        buttons: ['Cancel', 'Upgrade']
                    },
                    choices: [
                        { press: 'Cancel', to: 'stay' },
                        { press: 'Upgrade', to: 'done' }
                    ]
                },
                { id: 'stay', title: 'Nothing changes', screen: { heading: 'API keys', lines: ['Still 60 a minute'] } },
                { id: 'done', title: 'Limit raised', screen: { heading: 'API keys', toast: 'Limit raised to 600 a minute' } }
            ]
        }
    },
    sequence: {
        title: 'Sequence',
        use: 'Who calls whom, in what order.',
        notes: ['`from` and `to` are indexes into `actors`. `reply: true` draws a dashed return arrow.'],
        example: {
            actors: ['Client', 'API', 'Redis'],
            messages: [
                { from: 0, to: 1, text: 'GET /orders' },
                { from: 1, to: 2, text: 'take token' },
                { from: 2, to: 1, text: '0 left', reply: true },
                { from: 1, to: 0, text: '429', reply: true }
            ]
        }
    },
    architecture: {
        title: 'Architecture',
        use: 'Components inside boundaries, with labelled links.',
        notes: ['A node belongs to at most one group.'],
        example: {
            groups: [
                { label: 'API cluster', nodes: ['gw', 'lim'] },
                { label: 'Data', nodes: ['redis'] }
            ],
            nodes: [
                { id: 'gw', label: 'Gateway' },
                { id: 'lim', label: 'Limiter', emphasis: 'new' },
                { id: 'redis', label: 'Redis' }
            ],
            links: [
                { from: 'gw', to: 'lim' },
                { from: 'lim', to: 'redis', label: 'Lua' }
            ]
        }
    },
    state: {
        title: 'State machine',
        use: 'The states something moves through, and why.',
        notes: [
            '`initial` is drawn with a heavier outline. States listed in `emphasis` are painted as the fallback or failure states.'
        ],
        example: {
            initial: 'allowed',
            states: ['allowed', 'limited', 'failed_open'],
            transitions: [
                { from: 'allowed', to: 'limited', on: 'empty' },
                { from: 'limited', to: 'allowed', on: 'refill' },
                { from: 'allowed', to: 'failed_open', on: 'timeout' }
            ],
            emphasis: ['failed_open']
        }
    },
    schema: {
        title: 'Schema',
        use: 'Database tables, their columns and the relations between them: what a migration adds, alters or drops.',
        notes: [
            'A table has an `id` (its heading unless you give a `name`) and its columns in order. A column has a `name`, an optional `type` and `keys` (pk | fk | uk).',
            '`change: "added" | "changed" | "removed"` on a table, a column or a relation paints what the change does to it.',
            'A relation reads from `from` to `to`. Name the columns with `fromColumn` and `toColumn` and the line joins those rows. cardinality: many-to-one (the default: a foreign key on `from`) | one-to-one | one-to-many | many-to-many.'
        ],
        example: {
            tables: [
                {
                    id: 'plans',
                    columns: [
                        { name: 'id', type: 'uuid', keys: ['pk'] },
                        { name: 'name', type: 'text' },
                        { name: 'rpm', type: 'int', change: 'added' }
                    ]
                },
                {
                    id: 'api_keys',
                    columns: [
                        { name: 'id', type: 'uuid', keys: ['pk'] },
                        { name: 'plan_id', type: 'uuid', keys: ['fk'] },
                        { name: 'rpm_override', type: 'int', change: 'added' }
                    ]
                },
                {
                    id: 'limit_events',
                    change: 'added',
                    columns: [
                        { name: 'id', type: 'bigint', keys: ['pk'] },
                        { name: 'key_id', type: 'uuid', keys: ['fk'] },
                        { name: 'at', type: 'timestamptz' }
                    ]
                }
            ],
            relations: [
                { from: 'api_keys', fromColumn: 'plan_id', to: 'plans', toColumn: 'id' },
                { from: 'limit_events', fromColumn: 'key_id', to: 'api_keys', toColumn: 'id', change: 'added' }
            ]
        }
    },
    c4: {
        title: 'C4 view',
        use: 'A C4 context, container or component view: who uses the system, what it is made of, and what it talks to.',
        notes: [
            'kind: person | system | container | component | database | queue. `technology` and `description` are short lines under the label.',
            '`external: true` greys out an element outside the system being described. `emphasis: "new" | "changed"` paints it in the accent style.',
            'A boundary draws a box around the elements it lists; an element sits in one boundary at most. A relation can name its `technology` ("HTTPS").'
        ],
        example: {
            elements: [
                { id: 'dev', kind: 'person', label: 'API customer', description: 'Calls the public API' },
                { id: 'gw', kind: 'container', label: 'Gateway', technology: 'Node, Express' },
                {
                    id: 'lim',
                    kind: 'component',
                    label: 'Limiter',
                    technology: 'middleware',
                    description: 'A token bucket per key',
                    emphasis: 'new'
                },
                { id: 'redis', kind: 'database', label: 'Redis', technology: 'Redis 7' },
                { id: 'pager', kind: 'system', label: 'PagerDuty', external: true }
            ],
            boundaries: [{ label: 'API platform', elements: ['gw', 'lim', 'redis'] }],
            relations: [
                { from: 'dev', to: 'gw', label: 'calls', technology: 'HTTPS' },
                { from: 'gw', to: 'lim', label: 'checks each request' },
                { from: 'lim', to: 'redis', label: 'takes a token', technology: 'Lua' },
                { from: 'lim', to: 'pager', label: 'pages on fail-open' }
            ]
        }
    },
    mindmap: {
        title: 'Mind map',
        use: 'A topic broken into its parts: the scope of a change, the areas it touches, the open threads.',
        notes: [
            'The config is the centre node: a `label` and its `children`. Each child has a `label` and its own `children`, four levels deep at most, 80 nodes in all.',
            'Each top-level branch gets its own colour. `emphasis: "new" | "changed"` marks a node.'
        ],
        example: {
            label: 'Rate limiting',
            children: [
                { label: 'Limits', children: [{ label: 'Per plan' }, { label: 'Per-key override' }] },
                { label: 'Storage', children: [{ label: 'Redis bucket', emphasis: 'new' }] },
                { label: 'Failure', children: [{ label: 'Fail open' }, { label: 'Page on-call' }] },
                { label: 'Rollout', children: [{ label: 'Shadow mode' }, { label: 'Free tier first' }] }
            ]
        }
    },
    compare: {
        title: 'Before / after',
        use: 'Two diagrams, code excerpts or images side by side, with the difference between two diagrams painted.',
        notes: [
            'Each side is the id of a flow, sequence, architecture, state, code or image block, or an inline `{ type, config }` for one of those types. Its `label` is optional.',
            'highlight: added | removed | both | none. Nodes are matched by id, so it paints only when both sides are diagrams.'
        ],
        example: {
            left: {
                label: 'Today',
                block: {
                    type: 'flow',
                    config: {
                        nodes: [
                            { id: 'c', label: 'Client' },
                            { id: 'h', label: 'Handler' }
                        ],
                        edges: [{ from: 'c', to: 'h' }]
                    }
                }
            },
            right: { label: 'After', block: 'flow-proposed' },
            highlight: 'added'
        }
    },
    timeline: {
        title: 'Timeline',
        use: 'Rollout steps, milestones, migration order.',
        notes: ['`current` is the index of the step in progress.'],
        example: {
            current: 0,
            steps: [
                { label: 'Shadow mode', detail: 'log only' },
                { label: 'Free tier', detail: 'enforce' },
                { label: 'All tiers', detail: 'flag removed' }
            ]
        }
    },
    gantt: {
        title: 'Gantt chart',
        use: 'A schedule: tasks with durations and dependencies on a time axis. For an ordered list of steps without dates or lengths, use `timeline`.',
        notes: [
            '`duration` is in days; 0 is a milestone. `start` is the date of day 0; without it the axis counts days and weeks.',
            'A task starts at `at` (days from the start), else when every task in `after` ends, else when the task before it ends. `after` names earlier tasks only.',
            '`group` puts tasks under a heading. status: done | active.'
        ],
        example: {
            start: '2026-10-05',
            tasks: [
                { id: 'build', label: 'Build the limiter', group: 'Build', duration: 10, status: 'done' },
                { id: 'shadow', label: 'Shadow mode', group: 'Rollout', duration: 14, after: ['build'], status: 'active' },
                { id: 'free', label: 'Enforce on Free', group: 'Rollout', duration: 7, after: ['shadow'] },
                { id: 'all', label: 'All tiers', group: 'Rollout', duration: 7, after: ['free'] },
                { id: 'flag', label: 'Flag removed', group: 'Rollout', duration: 0, after: ['all'] }
            ]
        }
    },
    bar: {
        title: 'Bar chart',
        use: 'Compare magnitudes across a few categories. Colours come from the page, never from you.',
        notes: ['Each `data` row is the category label followed by one value per series.'],
        example: {
            orientation: 'horizontal',
            unit: 'req/min',
            stacked: true,
            series: ['Sustained', 'Burst'],
            data: [
                ['Free', 60, 60],
                ['Team', 600, 300],
                ['Business', 3000, 1000]
            ]
        }
    },
    line: {
        title: 'Line chart',
        use: 'A trend over time, with optional annotations.',
        notes: ['Every series has one value per `x`. Set `sample: true` when the numbers are illustrative, not measured.'],
        example: {
            unit: '429s per hour',
            x: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
            series: [{ name: 'Would-be 429s', values: [12, 18, 15, 22, 19] }],
            annotations: [{ x: 'Wed', text: 'Limits tuned' }],
            sample: true
        }
    },
    sankey: {
        title: 'Sankey',
        use: 'How a quantity splits and merges as it moves: traffic through a pipeline, volume by destination, cost by service.',
        notes: [
            'Each flow names its two nodes by label and carries a positive `value`. A pair flows once, and flows never loop back.',
            'Columns follow the flows from left to right. Colours come from the page.'
        ],
        example: {
            unit: 'req/min',
            flows: [
                { from: 'Requests', to: 'Free', value: 1200 },
                { from: 'Requests', to: 'Team', value: 3000 },
                { from: 'Requests', to: 'Business', value: 4800 },
                { from: 'Free', to: 'Allowed', value: 900 },
                { from: 'Free', to: '429', value: 300 },
                { from: 'Team', to: 'Allowed', value: 2900 },
                { from: 'Team', to: '429', value: 100 },
                { from: 'Business', to: 'Allowed', value: 4800 }
            ]
        }
    },
    riskMatrix: {
        title: 'Risk matrix',
        use: 'Likelihood against impact, 3 x 3.',
        notes: ['likelihood and impact: 1 (low) to 3 (high).'],
        example: {
            items: [
                { label: 'Limits too tight', likelihood: 3, impact: 2 },
                { label: 'Retry storms', likelihood: 2, impact: 2 },
                { label: 'Silent fail-open', likelihood: 1, impact: 3 }
            ]
        }
    },
    optionMatrix: {
        title: 'Option matrix',
        use: 'Options compared side by side against criteria. Use it, not a table, whenever you compare options: products, approaches, directions. Good in question context.',
        notes: [
            'One column per option, one row per criterion, and every row has one cell per option.',
            'A cell is a score from 0 to 3 (drawn as dots; more is better), short text, or `{ "text": "Auto-refresh only", "verdict": "bad" }`. verdict: good | mixed | bad.',
            '`recommended` is the index of the option you recommend; its column is highlighted.'
        ],
        example: {
            options: ['Fail open', 'Fail closed', 'Local bucket'],
            rows: [
                {
                    criterion: 'Uptime',
                    cells: [
                        { text: 'Unaffected', verdict: 'good' },
                        { text: 'Redis down is an outage', verdict: 'bad' },
                        { text: 'Unaffected', verdict: 'good' }
                    ]
                },
                {
                    criterion: 'Protection',
                    cells: [
                        { text: 'None while Redis is down', verdict: 'bad' },
                        { text: 'Full', verdict: 'good' },
                        { text: 'Per instance only', verdict: 'mixed' }
                    ]
                },
                { criterion: 'Effort', cells: [3, 3, 1] },
                { criterion: 'Moving parts', cells: ['None', 'None', 'A bucket per instance'] }
            ],
            recommended: 0
        }
    },
    fileTree: {
        title: 'File tree',
        use: 'Files the change will add or touch.',
        notes: ['change: added | modified | removed | renamed'],
        example: {
            root: 'src/',
            files: [
                { path: 'middleware/limiter.ts', change: 'added' },
                { path: 'lib/redis.ts', change: 'modified' },
                { path: 'config/plans.yaml', change: 'modified' }
            ]
        }
    },
    code: {
        title: 'Code / diff',
        use: 'A real excerpt from the repo, a proposed diff, or a snippet of code that is not in the repo yet: a new file, a config, a payload.',
        notes: [
            'mode: excerpt | diff | snippet. An excerpt names a tracked repo file and `lines` ("12-15"); the page reads the file itself, so it is never stale.',
            'A diff carries a unified `patch`. A snippet carries its code as `source`; `file` is optional and only titles it.',
            'The page highlights by `lang` (a highlight.js name such as `ts`, `json`, `yaml`, `sql`), else the file extension, else a guess, and folds by indentation, so indent code properly.'
        ],
        example: {
            file: 'src/lib/redis.ts',
            lines: '12-15',
            mode: 'diff',
            lang: 'ts',
            patch: '@@ -12,3 +12,4 @@\n export const redis = new Redis({\n-  maxRetries: 3,\n+  maxRetries: 1,\n+  commandTimeout: 50,\n });'
        }
    },
    image: {
        title: 'Annotated image',
        use: 'A screenshot or mockup with numbered pins.',
        notes: [
            "`src` is `asset:<file>`, a file you saved under the change folder's `.planroom/assets/`.",
            'Pin x and y run from 0 to 1 across the image.'
        ],
        example: {
            src: 'asset:errors.png',
            alt: 'Error-rate dashboard',
            pins: [{ x: 0.64, y: 0.42, text: '429s appear in this panel' }]
        }
    },
    mermaid: {
        title: 'Mermaid fallback',
        use: 'Escape hatch for a diagram no native block covers (a git graph, a quadrant chart). Prefer a native block when one fits.',
        example: {
            source: 'gitGraph\n  commit\n  branch limiter\n  commit\n  commit\n  checkout main\n  merge limiter'
        }
    },
    intuition: {
        title: 'Intuition',
        use: 'A concept as a simple intuition before any detail: the gist in plain words, made concrete with an everyday analogy, a picture and a worked example. Put it before the detail it introduces.',
        notes: [
            '`concept` names what it explains. `gist` is the intuition in a sentence or two of plain words, no jargon or code. Markdown.',
            '`like` is an everyday analogy: a `title` and, when the parts map, `pairs` of a `real` part and what it is `like`, with an optional `note`.',
            '`example` is a small worked example with concrete values. Markdown. `illustration` is an optional `image` config (`src`, `alt`, `pins`).',
            'Give an analogy, a picture or an example whenever one fits, and more than one when they each add something. `breaks` says where the intuition stops holding: always give it when it does.'
        ],
        example: {
            concept: 'Rate limiting',
            gist: 'Each API key gets a fixed number of requests an hour. Once they are used up, the caller waits.',
            like: {
                title: 'A ticket counter',
                pairs: [
                    { real: 'Request', like: 'Customer in the queue' },
                    { real: 'Token bucket', like: 'Tickets left for this hour' },
                    { real: '429 with Retry-After', like: '"Come back at 3pm"', note: 'the client is told when' }
                ]
            },
            example:
                'A key with 100 requests an hour sends its 101st at 2:40pm. It gets a 429 saying to retry at 3pm, when the bucket refills.',
            breaks: 'A counter serves one queue; the limiter keeps a bucket per API key.'
        }
    },
    stepThrough: {
        title: 'Step-through',
        use: 'A flow or sequence walked one step at a time: each step lights the nodes or messages it is about under a caption. The user moves through it with the arrow keys or buttons.',
        notes: [
            '`diagram` is an inline `{ type: "flow" | "sequence", config }`.',
            "A flow step lights `nodes` by id; a sequence step lights `messages` by index into the sequence's `messages`.",
            'Keep it to the few steps that matter, each caption one sentence. Under reduced motion every step shows at once.'
        ],
        example: {
            diagram: {
                type: 'sequence',
                config: {
                    actors: ['Client', 'API', 'Redis'],
                    messages: [
                        { from: 0, to: 1, text: 'GET /orders' },
                        { from: 1, to: 2, text: 'take token' },
                        { from: 2, to: 1, text: '0 left', reply: true },
                        { from: 1, to: 0, text: '429', reply: true }
                    ]
                }
            },
            steps: [
                { caption: 'Every request asks the limiter first.', messages: [0, 1] },
                { caption: 'Redis says the bucket is empty.', messages: [2] },
                { caption: 'The client gets 429 and when to retry.', messages: [3] }
            ]
        }
    },
    codeWalk: {
        title: 'Code walk',
        use: 'A path through the code followed a step at a time, as a debugger would, jumping into the functions it calls: the steps listed on the left, the one on show large on the right with what it does to the data. Use it where the order things run in matters more than where the code sits: a request through its handlers, a retry loop, a state change across modules.',
        notes: [
            'Each step has a short `title`, the `fn` it is in, and its call `depth`: 0 at the entry point, 1 inside a function it calls, and back to 0 when that returns. The page shows the call stack from them.',
            '`note` says what the step does to the data, in a sentence or two of plain words, with inline or fenced code where it helps. Markdown.',
            '`pseudo` is the step as pseudo code: a few short lines that keep the names in the code and drop the noise. The page colours it as code: control words (`if`, `for each`, `return`), `->`, numbers, "strings", `calls()` and `.properties`, and a `#` or `//` comment to the end of the line, such as `# attempt = 2`. With `file` and `lines` the reader switches to the real code, read live from the repo (in a review, the commit under review). Give `file` and `lines` whenever the step is in a tracked file.',
            'Every step needs a `note`, `pseudo` or the real code. Keep to the steps that matter, 3 to 12 as a rule. The reader can ask about any step; the question quotes its title, so make titles distinct.'
        ],
        example: {
            title: 'A failed send, to its next attempt',
            steps: [
                {
                    title: 'The send fails',
                    fn: 'send()',
                    note: 'The delivery throws, so the loop catches it with `attempt` at 1.',
                    pseudo: 'try deliver(job)\ncatch error -> handle it',
                    file: 'src/send.ts',
                    lines: '4-8'
                },
                {
                    title: 'Ask the policy whether to retry',
                    fn: 'shouldRetry()',
                    depth: 1,
                    note: 'Stops once `attempt` reaches `policy.maxAttempts`; a 4xx never retries.',
                    pseudo: 'if attempt >= policy.maxAttempts -> no\nif error is a client error -> no\notherwise -> yes',
                    file: 'src/policy.ts',
                    lines: '12-20'
                },
                {
                    title: 'Wait, then go round again',
                    fn: 'send()',
                    note: 'Sleeps `200ms * 2^attempt`, capped at 5s, then loops with `attempt + 1`.',
                    pseudo: 'sleep(min(200ms * 2^attempt, 5s))\nattempt += 1, loop'
                }
            ]
        }
    },
    yourTake: {
        title: 'Your take',
        use: 'Review only. A card that makes the reviewer commit to their own view before seeing yours: predict, pros and cons, risk rating or an understanding check. Your view is hidden until they answer, and their answer reaches you as a `take.answer` event.',
        notes: [
            'kind: predict | prosCons | risk | check. Use only the kinds the preferences enable.',
            '`predict`: a `prompt` asked before the slide explains it, optional `options` to pick from, your `answer` (one of the options when there are options) and its `explanation`.',
            "`prosCons`: an optional `prompt` and your own `pros` and `cons`, shown beside the reviewer's with the overlap marked.",
            '`risk`: your `ratings` for correctness, performance, security and maintainability, 1 (low risk) to 5 (high), and optionally `why`.',
            '`check`: one multiple-choice `question` per chapter, its `options`, the index of the `correct` one, an `explanation`, and the `slide` id that explains it. No score is kept.'
        ],
        example: {
            kind: 'predict',
            prompt: 'What happens to a request when Redis is down?',
            options: ['It gets a 503', 'It goes through unlimited', 'It waits for Redis'],
            answer: 'It goes through unlimited',
            explanation: 'The limiter fails open: availability wins, and on-call is paged.'
        }
    },
    impactMap: {
        title: 'Impact map',
        use: "Review only, and once per round: the What it might impact chapter's slide. The areas the change might reach beyond its diff, drawn around it. The reviewer opens an area to read how the change reaches it and adds their questions and concerns under it; moving on from the slide sends them to you as an `impact.send` event.",
        notes: [
            '2 to 8 `areas`, each an `id` (lowercase, hyphens), a `title`, a one-line `summary` of how the change reaches it, and up to 4 `blocks`: the ids of blocks that explain it, sent with `doc.block.upsert`.',
            'Explain each area by showing it: a `flow` or `sequence` of the path from the change, a `stepThrough` or an `html` visual to animate it, `code` for the caller or config it meets.',
            'The reviewer can add areas of their own. Changing the map after they sent their concerns drops those on areas it no longer has, and takes them again.'
        ],
        example: {
            areas: [
                {
                    id: 'billing',
                    title: 'Billing exports',
                    summary: 'The nightly export reads the retry count this change caps.',
                    blocks: ['billing-flow']
                },
                {
                    id: 'alerts',
                    title: 'On-call alerts',
                    summary: 'Fewer retries means the timeout alert fires sooner.',
                    blocks: ['alerts-steps', 'alerts-config']
                }
            ]
        }
    },
    html: {
        title: 'Interactive visual',
        use: 'Review only, and only for an interactive visual no other block or SVG can show: a slider over a retry policy, a state machine to play, a small simulation. It runs in a sandboxed frame with no network and no access to the page.',
        notes: [
            '`html` is the body of a document, with its CSS and script inline. `alt` describes what it shows; `height` is in pixels.',
            'No links, no forms and no network: `fetch`, images from URLs and fonts from URLs are all blocked. Inline images and fonts as `data:` URLs.',
            'As the only block on a slide it fills the slide. The page labels it "interactive, sandboxed".'
        ],
        example: {
            title: 'Retry delay by attempt',
            alt: 'A slider for the base delay and the retry delays it gives for five attempts',
            height: 220,
            html: '<label>Base <input id="b" type="range" min="50" max="500" value="100"></label><p id="out"></p><script>const b=document.getElementById("b");const show=()=>{document.getElementById("out").textContent=[0,1,2,3,4].map(n=>b.value*2**n+" ms").join(", ")};b.oninput=show;show();</script>'
        }
    }
};
