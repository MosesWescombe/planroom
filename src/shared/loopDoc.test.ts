import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LOOP_END, LOOP_SKILLS, LOOP_START, renderLoopRules, withLoopRules } from './loopDoc.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

describe('the generated loop rules', () => {
    it.each(LOOP_SKILLS)('$path holds the current loop rules (run pnpm generate:blocks-doc)', ({ path, kind }) => {
        const skill = readFileSync(`${repoRoot}${path}`, 'utf8');
        expect(skill).toContain(LOOP_START);
        expect(withLoopRules(skill, kind)).toBe(skill);
    });

    it('names each skill its own channel source and the one who acts on its page', () => {
        expect(renderLoopRules('review')).toContain('<channel source="planroom-review"');
        expect(renderLoopRules('review')).toContain("for the reviewer's next events");
        expect(renderLoopRules('annotate')).toContain("for the author's next events");
        expect(renderLoopRules('plan')).toContain('server:planroom`');
    });

    it('tells only the skills that run subagents to end the turn while they run', () => {
        for (const kind of ['plan', 'ask', 'review'] as const) expect(renderLoopRules(kind)).toContain('`subagents: []`');
        for (const kind of ['pitch', 'annotate'] as const) expect(renderLoopRules(kind)).not.toContain('subagents');
    });

    it('wraps every line at 120 characters and never breaks a code span', () => {
        for (const { kind } of LOOP_SKILLS)
            for (const line of renderLoopRules(kind).split('\n')) {
                expect(line.length).toBeLessThanOrEqual(120);
                expect((line.match(/`/g) ?? []).length % 2).toBe(0);
            }
    });

    it('refuses a skill with no markers to put the rules between', () => {
        expect(() => withLoopRules('# A skill\n', 'plan')).toThrow('No generated loop markers');
        expect(withLoopRules(`a\n${LOOP_START}\nold\n${LOOP_END}\nb`, 'pitch')).toMatch(
            /^a\n<!-- Generated[\s\S]*End of generated loop rules\. -->\nb$/
        );
    });
});
