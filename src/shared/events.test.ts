import { describe, expect, it } from 'vitest';
import {
    AGENT_EVENTS,
    type AgentEventType,
    agentEvent,
    agentEventOwner,
    agentEventTypes,
    emitBatch,
    type LoggedEventType,
    loggedEvent,
    PAGE_REQUESTS,
    type PageRequestType,
    pageRequest,
    pageRequestOwner
} from './events.js';
import { exampleCard } from './pitchCatalog.js';

const anchor = { target: 'block:b1', position: { start: 0, end: 5 }, quote: { exact: 'hello', prefix: '', suffix: ' world' } };
const question = { id: 'Q-1', group: 'scope', title: 'T', input: 'single', options: [{ id: 'a', label: 'A' }] };

const agentSamples: Record<AgentEventType, unknown> = {
    'question.upsert': { type: 'question.upsert', question },
    'question.close': { type: 'question.close', id: 'Q-9', reason: 'You ruled out penalties in Q-04' },
    'question.merge': { type: 'question.merge', id: 'Q-9', into: 'Q-4' },
    'understanding.update': { type: 'understanding.update', text: 'We are adding rate limits.' },
    'stage.advance': { type: 'stage.advance', to: 'deep-dive', reason: 'Only the gateway can see every request' },
    'doc.section.upsert': { type: 'doc.section.upsert', section: { id: 's1', title: 'Summary', order: 1, blocks: ['b1'] } },
    'doc.block.upsert': { type: 'doc.block.upsert', block: { id: 'b1', type: 'text', config: { body: 'Hi' } } },
    'comment.reply': {
        type: 'comment.reply',
        threadId: 'C-1',
        text: 'Done',
        touched: [{ ref: 'section:s1', note: '§1 edited' }]
    },
    'comment.edit': { type: 'comment.edit', messageId: 'C-1.2', text: 'Done, with an expiry' },
    'suggestion.decline': { type: 'suggestion.decline', id: 'S-1', reason: 'Covered by Q-3' },
    'proposal.trace': { type: 'proposal.trace', spec: 'rate-limits', requirement: 'Fail open', questions: ['Q-12'] },
    'proposal.ready': { type: 'proposal.ready' },
    'slide.upsert': { type: 'slide.upsert', slide: { id: 'why-1', chapter: 'why', order: 1, title: 'Why', blocks: ['b1'] } },
    'slide.remove': { type: 'slide.remove', id: 'why-1' },
    'deck.progress': { type: 'deck.progress', pictures: { drawn: 2, total: 4 }, review: '3 of 5 reviewers done' },
    'deck.publish': { type: 'deck.publish' },
    'item.upsert': {
        type: 'item.upsert',
        item: {
            id: 'I-1',
            kind: 'question',
            title: 'Why three retries?',
            body: 'Three retries at 100 ms can outlast the caller timeout.',
            confidence: 0.8,
            anchor: { file: 'src/retry.ts', side: 'new', start: 40, end: 44 },
            draft: 'Why three retries here?'
        }
    },
    'item.withdraw': { type: 'item.withdraw', id: 'I-2', reason: 'The caller handles it' },
    'summary.draft': { type: 'summary.draft', text: 'Looks good once the retry cap is fixed.' },
    'earlier.label': { type: 'earlier.label', key: '1/item:I-1', label: 'addressed', note: 'Capped at two' },
    'read.outline': {
        type: 'read.outline',
        pages: [
            {
                id: 'retry-limit',
                kind: 'concept',
                title: 'The retry limit is a setting',
                order: 1,
                pieces: [{ id: 'send', file: 'src/send.ts', lines: '10-20', view: 'now' }]
            }
        ]
    },
    'read.page.upsert': {
        type: 'read.page.upsert',
        page: { id: 'retry-limit', summary: 'Retries now stop at the policy limit.', pieces: [{ id: 'send', note: 'The loop.' }] }
    },
    'read.page.add': {
        type: 'read.page.add',
        page: 'retry-limit',
        threadId: 'C-1',
        piece: 'send',
        text: 'The caller locks first.'
    },
    'read.page.walk': {
        type: 'read.page.walk',
        page: 'retry-limit',
        walk: {
            steps: [
                {
                    title: 'The send fails',
                    fn: 'send()',
                    pseudo: 'try deliver\ncatch -> retry?',
                    file: 'src/send.ts',
                    lines: '4-8'
                },
                { title: 'Ask the policy', fn: 'shouldRetry()', depth: 1, note: 'Stops at `maxAttempts`.' }
            ]
        }
    },
    'quiz.add': {
        type: 'quiz.add',
        questions: [
            {
                about: 'block:how-flow',
                question: 'What does the limiter do when Redis is down?',
                choices: ['Fails open', 'Fails closed'],
                answer: 0,
                explanation: 'The write-up keeps requests flowing and counts the misses.'
            }
        ]
    },
    'card.upsert': { type: 'card.upsert', card: exampleCard },
    'scope.set': {
        type: 'scope.set',
        scope: { ticket: 'PLAT-412', title: 'Retry failed syncs', bullets: ['Retry a failed device sync three times'] }
    },
    'annotation.upsert': {
        type: 'annotation.upsert',
        annotation: {
            id: 'a1',
            kind: 'outOfScope',
            anchor: { file: 'src/sync.ts', start: 40, end: 44 },
            text: 'Fixes a typo the retry log showed.',
            opinion: 'This could be its own PR.'
        }
    },
    'annotation.withdraw': { type: 'annotation.withdraw', id: 'a1', reason: 'The rework removed the change' },
    'snapshot.take': { type: 'snapshot.take', reason: 'split the retry loop' }
};

const pageSamples: Record<PageRequestType, unknown> = {
    'answer.submit': { type: 'answer.submit', questionId: 'Q-1', version: 2, answer: { choice: 'a', note: 'n' } },
    'question.reopen': { type: 'question.reopen', questionId: 'Q-1' },
    'conflict.resolve': { type: 'conflict.resolve', questionId: 'Q-1', choice: 'change-other' },
    'question.suggest': { type: 'question.suggest', text: 'Should internal keys skip limits?' },
    'comment.create': { type: 'comment.create', anchor, intent: 'change', text: 'Needs an owner' },
    'thread.reply': { type: 'thread.reply', threadId: 'C-1', text: 'Thanks' },
    'comment.resolve': { type: 'comment.resolve', threadId: 'C-1' },
    'thread.edit': { type: 'thread.edit', threadId: 'C-1', messageId: 'C-1.1', text: 'Overrides need an owner' },
    'thread.delete': { type: 'thread.delete', threadId: 'C-1', messageId: 'C-1.1' },
    'message.send': { type: 'message.send', text: 'Keep the EU edge in mind' },
    'review.mark': { type: 'review.mark', sectionId: 's1', reviewed: true },
    'checklist.tick': { type: 'checklist.tick', blockId: 'b1', item: '0', done: true },
    'assumption.confirm': { type: 'assumption.confirm', blockId: 'b1' },
    'block.fix': { type: 'block.fix', blockId: 'b1' },
    'edit.undo': { type: 'edit.undo', revision: 3 },
    'stage.advance': { type: 'stage.advance', to: 'explore' },
    'phase.complete': { type: 'phase.complete', path: 'assumptions', direction: 'redis' },
    'phase.submit': { type: 'phase.submit', changeId: 'add-x', revision: 4, validate: true, anyway: false },
    'validation.rerun': { type: 'validation.rerun' },
    'proposal.accept': { type: 'proposal.accept' },
    'proposal.requestChanges': { type: 'proposal.requestChanges', text: 'Split the spec' },
    'session.end': { type: 'session.end' },
    'session.reopen': { type: 'session.reopen' },
    'ask.done': { type: 'ask.done' },
    'layout.pick': { type: 'layout.pick', layout: 'beforeAfter' },
    'layout.fill': { type: 'layout.fill', layout: 'scorecard' },
    'card.export': { type: 'card.export', how: 'copy' },
    'take.answer': { type: 'take.answer', blockId: 'take-1', answer: { kind: 'predict', guess: 'It fails open' } },
    'walkthrough.done': { type: 'walkthrough.done', how: 'skipped' },
    'impact.save': { type: 'impact.save', concerns: { billing: ['Does the export retry?'] }, added: [] },
    'impact.send': { type: 'impact.send' },
    'reviewers.start': {
        type: 'reviewers.start',
        technique: 'readthrough',
        reviewers: { strength: 'none', model: 'haiku', effort: 'low' }
    },
    'read.tick': { type: 'read.tick', piece: 'send', read: true, how: 'auto' },
    'read.mark': { type: 'read.mark', pieces: ['send', 'retry'] },
    'read.walk': { type: 'read.walk', page: 'retry-limit' },
    'comments.handoff': { type: 'comments.handoff' },
    'item.react': { type: 'item.react', itemId: 'I-1', verdict: 'reject', reason: 'Handled in the caller' },
    'comment.choose': { type: 'comment.choose', key: 'item:I-1', task: true },
    'note.save': { type: 'note.save', anchor: { file: 'src/retry.ts', side: 'new', start: 12 }, text: 'Nice' },
    'note.delete': { type: 'note.delete', id: 'N-1' },
    'note.restore': { type: 'note.restore', id: 'N-1' },
    'summary.edit': { type: 'summary.edit', text: 'Ship it' },
    'comments.open': { type: 'comments.open' },
    'comments.post': { type: 'comments.post', choices: { 'item:I-1': 'reanchor' } },
    'earlier.confirm': { type: 'earlier.confirm', key: '1/item:I-1', confirmed: true },
    'review.retarget': { type: 'review.retarget', pr: '412' },
    'preferences.set': {
        type: 'preferences.set',
        preferences: {
            takes: { predict: true, prosCons: true, risk: false, check: true },
            density: 'light',
            views: { pins: true, diff: true, charts: false, heatmap: true, matrix: true }
        }
    },
    'quiz.request': { type: 'quiz.request', seen: ['block:how-flow', 'item:I-1', 'piece:1:send'] },
    'scope.edit': { type: 'scope.edit', scope: { ticket: 'PLAT-412', bullets: ['Retry failed syncs', 'Log each retry'] } },
    'annotation.mark': { type: 'annotation.mark', id: 'a1', dropped: true },
    'density.set': { type: 'density.set', density: 'light' },
    'push.request': { type: 'push.request' },
    'head.check': { type: 'head.check' },
    'annotations.post': { type: 'annotations.post', choices: { 'annotation:a1': 'reanchor' } }
};

const at = { seq: 1, at: '2026-09-29T00:00:00.000Z' };
const loggedSamples: Record<LoggedEventType, unknown> = {
    'answer.submit': {
        ...at,
        type: 'answer.submit',
        questionId: 'Q-1',
        version: 1,
        answer: { choice: 'a' },
        summary: 'A',
        stale: false
    },
    'question.reopen': { ...at, type: 'question.reopen', questionId: 'Q-1' },
    'conflict.resolve': { ...at, type: 'conflict.resolve', questionId: 'Q-1', choice: 'keep', other: 'Q-3' },
    'question.suggest': { ...at, type: 'question.suggest', suggestionId: 'S-1', text: 'Q?' },
    'comment.create': { ...at, type: 'comment.create', threadId: 'C-1', anchor, intent: 'wrong', text: 'No' },
    'thread.reply': { ...at, type: 'thread.reply', threadId: 'C-1', text: 'Also' },
    'comment.resolve': { ...at, type: 'comment.resolve', threadId: 'C-1' },
    'thread.edit': { ...at, type: 'thread.edit', threadId: 'C-1', messageId: 'C-1.1', text: 'Overrides need an owner' },
    'thread.delete': { ...at, type: 'thread.delete', threadId: 'C-1', messageId: 'C-1.1', thread: true },
    'message.send': { ...at, type: 'message.send', threadId: 'M-1', text: 'Hi' },
    'checklist.tick': { ...at, type: 'checklist.tick', blockId: 'b1', item: '0', done: false },
    'assumption.confirm': { ...at, type: 'assumption.confirm', blockId: 'b1', title: 'Per region' },
    'block.fix': { ...at, type: 'block.fix', blockId: 'b1', blockType: 'bar', issues: [{ path: 'data[0]', message: 'bad' }] },
    'stage.advance': { ...at, type: 'stage.advance', to: 'explore', open: [{ questionId: 'Q-2', title: 'T', status: 'open' }] },
    'phase.complete': {
        ...at,
        type: 'phase.complete',
        path: 'assumptions',
        direction: { id: 'redis', label: 'Redis token bucket' },
        assumptions: [{ questionId: 'Q-2', title: 'T', status: 'open' }]
    },
    'phase.submit': { ...at, type: 'phase.submit', changeId: 'add-x', revision: 4, validate: true, outstanding: [] },
    'proposal.accept': { ...at, type: 'proposal.accept', changeId: 'add-x' },
    'proposal.requestChanges': { ...at, type: 'proposal.requestChanges', openComments: ['C-2'] },
    'session.end': { ...at, type: 'session.end', how: 'finished' },
    'session.reopen': { ...at, type: 'session.reopen', from: 'accepted' },
    'ask.done': { ...at, type: 'ask.done', context: '# Auth migration\n', file: 'docs/auth.md' },
    'layout.pick': { ...at, type: 'layout.pick', layout: 'beforeAfter' },
    'layout.fill': { ...at, type: 'layout.fill', layout: 'scorecard', needs: 'needs one evidence number' },
    'card.export': {
        ...at,
        type: 'card.export',
        how: 'download',
        file: '/Users/me/Planroom/2026-12-14 planroom split-app-css.png'
    },
    'validation.result': {
        ...at,
        type: 'validation.result',
        passed: false,
        issues: [{ level: 'ERROR', path: 'specs', message: 'x' }],
        trigger: 'rerun'
    },
    'streaming.check': { ...at, type: 'streaming.check', questions: [{ questionId: 'Q-3', title: 'Which store?' }] },
    'edit.undone': { ...at, type: 'edit.undone', revision: 3, newRevision: 5, blocks: ['b1'], sections: [] },
    'take.answer': {
        ...at,
        type: 'take.answer',
        blockId: 'take-1',
        kind: 'risk',
        answer: { kind: 'risk', ratings: { security: 4, correctness: 2 } },
        summary: 'correctness 2, security 4'
    },
    'walkthrough.done': { ...at, type: 'walkthrough.done', how: 'finished', round: 1 },
    'impact.send': {
        ...at,
        type: 'impact.send',
        round: 1,
        areas: [
            { id: 'billing', title: 'Billing exports', concerns: ['Does the export retry?'] },
            { title: 'Search', concerns: [] }
        ]
    },
    'item.react': { ...at, type: 'item.react', itemId: 'I-1', title: 'Retry cap', verdict: 'reword', text: 'Cap it at two?' },
    'reviewers.start': {
        ...at,
        type: 'reviewers.start',
        round: 1,
        technique: 'both',
        reviewers: { strength: 'thorough', model: 'opus', effort: 'medium' }
    },
    'preferences.change': {
        ...at,
        type: 'preferences.change',
        preferences: {
            takes: { predict: false, prosCons: true, risk: true, check: true },
            density: 'normal',
            views: { pins: true, diff: true, charts: true, heatmap: true, matrix: true }
        }
    },
    'review.retarget': {
        ...at,
        type: 'review.retarget',
        target: { kind: 'pr', host: 'bitbucket', workspace: 'acme', repo: 'api', number: 412 },
        title: 'Cap the retries',
        link: 'https://bitbucket.org/acme/api/pull-requests/412'
    },
    'review.posted': { ...at, type: 'review.posted', round: 1, posted: 6, total: 7, failed: ['item:I-5'], drafts: true },
    'read.walk': { ...at, type: 'read.walk', round: 1, page: 'retry-limit', title: 'The retry limit is a setting' },
    'quiz.request': {
        ...at,
        type: 'quiz.request',
        seen: [{ ref: 'block:how-flow', what: 'flow block in §3 "How it works"' }],
        asked: []
    },
    'scope.edit': { ...at, type: 'scope.edit', scope: { bullets: ['Retry failed syncs'] } },
    'annotation.mark': { ...at, type: 'annotation.mark', id: 'a1', dropped: false, reworded: true, text: 'Keeps retries short.' },
    'density.set': { ...at, type: 'density.set', density: 'heavy', from: 'normal' },
    'push.request': { ...at, type: 'push.request', branch: 'feature/retry' },
    'annotate.posted': { ...at, type: 'annotate.posted', posted: 6, total: 7, failed: ['annotation:a3'] }
};

describe('agent events', () => {
    it('covers every agent event type with a sample', () => {
        expect(Object.keys(agentSamples).sort()).toEqual([...agentEventTypes].sort());
    });

    it.each(Object.entries(agentSamples))('%s round-trips', (_type, sample) => {
        const parsed = agentEvent.parse(sample);
        expect(agentEvent.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    });

    it('batches up to 100 events, or none with a doing', () => {
        expect(emitBatch.safeParse({ events: [] }).success).toBe(false);
        expect(emitBatch.safeParse({ events: [], doing: 'researching the callers' }).success).toBe(true);
        expect(emitBatch.safeParse({ events: [], subagents: [] }).success).toBe(true);
        expect(emitBatch.safeParse({ events: [agentSamples['proposal.ready']], summary: 'Done' }).success).toBe(true);
    });

    it('has no event that carries HTML for the page', () => {
        expect(agentEventTypes.some((type) => /html/i.test(type))).toBe(false);
    });
});

describe('page requests and logged events', () => {
    it.each(Object.entries(pageSamples))('page request %s round-trips', (_type, sample) => {
        const parsed = pageRequest.parse(sample);
        expect(pageRequest.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    });

    it.each(Object.entries(loggedSamples))('logged event %s round-trips', (_type, sample) => {
        const parsed = loggedEvent.parse(sample);
        expect(loggedEvent.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
    });

    it('a rewording needs its text, and a rejection needs no reason', () => {
        expect(pageRequest.safeParse({ type: 'item.react', itemId: 'I-1', verdict: 'reword' }).success).toBe(false);
        expect(pageRequest.safeParse({ type: 'item.react', itemId: 'I-1', verdict: 'reject' }).success).toBe(true);
        expect(pageRequest.safeParse({ type: 'item.react', itemId: 'I-1', verdict: 'agree' }).success).toBe(true);
    });

    it('trims page text and refuses blank text', () => {
        expect(pageRequest.parse({ type: 'message.send', text: '  hi  ' })).toEqual({ type: 'message.send', text: 'hi' });
        expect(pageRequest.safeParse({ type: 'message.send', text: '   ' }).success).toBe(false);
    });
});

describe('pitch events', () => {
    it('lets a pitch send its card and reply to pins, and nothing of a plan', () => {
        expect([...AGENT_EVENTS.pitch].sort()).toEqual(['card.upsert', 'comment.edit', 'comment.reply']);
        expect(AGENT_EVENTS.pitch.has('question.upsert')).toBe(false);
    });

    it.each(['plan', 'ask', 'review'] as const)('refuses a pitch event in %s, naming the pitch as its owner', (kind) => {
        expect(AGENT_EVENTS[kind].has('card.upsert')).toBe(false);
        expect(agentEventOwner('card.upsert')).toBe('pitch');
        for (const type of ['layout.pick', 'layout.fill', 'card.export'] as const) {
            expect(PAGE_REQUESTS[kind].has(type)).toBe(false);
            expect(pageRequestOwner(type)).toBe('pitch');
        }
    });

    it('takes pins, layouts, exports and ending in a pitch, and no answers', () => {
        for (const type of ['comment.create', 'layout.pick', 'layout.fill', 'card.export', 'session.end'] as const)
            expect(PAGE_REQUESTS.pitch.has(type)).toBe(true);
        expect(PAGE_REQUESTS.pitch.has('answer.submit')).toBe(false);
    });

    it('refuses a card.upsert whose card breaks a limit', () => {
        const parsed = agentEvent.safeParse({ type: 'card.upsert', card: { ...exampleCard, title: 'x'.repeat(71) } });
        expect(parsed.success).toBe(false);
        expect(parsed.error?.issues[0]?.path).toEqual(['card', 'title']);
    });

    it('takes a pin on the card as a comment anchor', () => {
        const pin = {
            type: 'comment.create',
            anchor: { target: 'card', pin: { x: 0.4, y: 0.9 } },
            intent: 'wrong',
            text: 'The ask is wrong'
        };
        expect(pageRequest.parse(pin)).toMatchObject({ anchor: { target: 'card', pin: { x: 0.4, y: 0.9 } } });
        expect(pageRequest.safeParse({ ...pin, anchor: { target: 'card', pin: { x: 1.2, y: 0 } } }).success).toBe(false);
    });
});

describe('the "Also make a pitch card" flag', () => {
    it.each(['proposal.accept', 'ask.done'] as const)('rides %s when ticked, and is off when left out', (type) => {
        expect(pageRequest.parse({ type, pitchCard: true })).toEqual({ type, pitchCard: true });
        expect(pageRequest.parse({ type })).toEqual({ type, pitchCard: false });
    });

    it('reads closing events logged before the flag existed as no card', () => {
        expect(loggedEvent.parse(loggedSamples['proposal.accept'])).toMatchObject({ pitchCard: false });
        expect(loggedEvent.parse(loggedSamples['ask.done'])).toMatchObject({ pitchCard: false });
        expect(loggedEvent.parse({ ...at, type: 'ask.done', context: '', pitchCard: true })).toMatchObject({ pitchCard: true });
    });
});

describe('annotate events', () => {
    const own = ['scope.set', 'annotation.upsert', 'annotation.withdraw', 'snapshot.take'] as const;
    const ownRequests = [
        'scope.edit',
        'annotation.mark',
        'density.set',
        'push.request',
        'head.check',
        'annotations.post'
    ] as const;

    it('takes its own events and replies in an annotation, and nothing of a review or a plan', () => {
        expect([...AGENT_EVENTS.annotate].sort()).toEqual(['comment.edit', 'comment.reply', ...own].sort());
        for (const type of ['item.upsert', 'slide.upsert', 'question.upsert', 'card.upsert'] as const)
            expect(AGENT_EVENTS.annotate.has(type)).toBe(false);
        for (const type of ['comments.post', 'item.react', 'answer.submit', 'layout.pick'] as const)
            expect(PAGE_REQUESTS.annotate.has(type)).toBe(false);
    });

    it.each(['plan', 'ask', 'review', 'pitch'] as const)(
        'refuses an annotate event in %s, naming the annotation as its owner',
        (kind) => {
            for (const type of own) {
                expect(AGENT_EVENTS[kind].has(type)).toBe(false);
                expect(agentEventOwner(type)).toBe('annotate');
            }
            for (const type of ownRequests) {
                expect(PAGE_REQUESTS[kind].has(type)).toBe(false);
                expect(pageRequestOwner(type)).toBe('annotate');
            }
        }
    );

    it("takes the author's own comments, pushback, the switch to a PR and ending in an annotation", () => {
        for (const type of [
            ...ownRequests,
            'note.save',
            'note.delete',
            'note.restore',
            'comment.create',
            'message.send',
            'review.retarget',
            'session.end'
        ] as const)
            expect(PAGE_REQUESTS.annotate.has(type)).toBe(true);
    });

    it('refuses a comment with no lines and a suggestion with an opinion', () => {
        const annotation = { id: 'a1', kind: 'why', anchor: { file: 'src/sync.ts' }, text: 'Why.' };
        expect(agentEvent.safeParse({ type: 'annotation.upsert', annotation }).success).toBe(false);
        expect(
            agentEvent.safeParse({ type: 'annotation.upsert', annotation: { ...annotation, kind: 'suggestion' } }).success
        ).toBe(true);
        expect(
            agentEvent.safeParse({
                type: 'annotation.upsert',
                annotation: { ...annotation, kind: 'suggestion', opinion: 'Split it' }
            }).success
        ).toBe(false);
    });

    it('needs a drop or a text on a mark', () => {
        expect(pageRequest.safeParse({ type: 'annotation.mark', id: 'a1' }).success).toBe(false);
        expect(pageRequest.parse({ type: 'annotation.mark', id: 'a1', text: null })).toEqual({
            type: 'annotation.mark',
            id: 'a1',
            text: null
        });
    });
});
