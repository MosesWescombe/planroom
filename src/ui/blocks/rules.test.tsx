import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { blockCatalog } from '../../shared/blockCatalog';
import { rulesConfig } from '../../shared/blocks';
import { defined } from '../../test/harness';
import { RulesBlock } from './rules';

/** Render a rules block from a config as the agent sends it, defaults filled in by the schema. */
function renderRules(input: unknown) {
    return render(<RulesBlock id="r1" config={rulesConfig.parse(input)} placement="writeup" />);
}

/** The numbered checks, in order. */
function checks() {
    return within(screen.getByRole('list')).getAllByRole('listitem');
}

describe('the rules block', () => {
    it('numbers the checks in order under the subject and says the first match wins', () => {
        renderRules(blockCatalog.rules.example);
        expect(screen.getByText('What the limiter does with a request')).toBeInTheDocument();
        expect(screen.getByText('Checked in order. The first match wins.')).toBeInTheDocument();
        const items = checks();
        expect(items).toHaveLength(3);
        expect(items.map((item) => item.querySelector('.rule-mark')?.textContent)).toEqual(['1', '2', '3']);
        expect(items[0]).toHaveTextContent('The key is on the allow list');
        expect(within(defined(items[0])).getByText('allowList.has(key)').tagName).toBe('CODE');
    });

    it('announces each tone in words beside its icon, and leaves a neutral result plain', () => {
        renderRules({
            rules: [
                { when: 'A', result: 'Pass', tone: 'ok' },
                { when: 'B', result: 'Refuse', tone: 'error' },
                { when: 'C', result: 'Slow down', tone: 'warning' },
                { when: 'D', result: 'Queue it' }
            ]
        });
        const [ok, error, warning, neutral] = checks().map((item) => defined(item.querySelector('.rule-result')));
        expect(ok).toHaveTextContent('Pass (success)');
        expect(error).toHaveTextContent('Refuse (error)');
        expect(warning).toHaveTextContent('Slow down (warning)');
        expect(neutral).toHaveTextContent(/^Queue it$/);
        expect(ok?.querySelector('svg')).not.toBeNull();
        expect(neutral?.querySelector('svg')).toBeNull();
    });

    it('closes with the otherwise row and then the step every path ends in, outside the numbered list', () => {
        renderRules(blockCatalog.rules.example);
        const otherwise = defined(screen.getByText('Otherwise').closest('.rule'));
        const always = defined(screen.getByText('Then, every time').closest('.rule'));
        expect(otherwise).toHaveTextContent('Take a token and pass (success)');
        expect(always).toHaveTextContent('Set the RateLimit headers');
        expect(within(screen.getByRole('list')).queryByText('Otherwise')).toBeNull();
        expect(otherwise.compareDocumentPosition(always) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('marks an added, changed or removed rule in words as well as colour', () => {
        renderRules({
            rules: [
                { when: 'A', result: 'One', change: 'added' },
                { when: 'B', result: 'Two', change: 'changed' },
                { when: 'C', result: 'Three', change: 'removed' },
                { when: 'D', result: 'Four' }
            ],
            otherwise: { result: 'Five', change: 'added' }
        });
        const items = checks();
        expect(items.map((item) => item.querySelector('.rule-change')?.textContent ?? null)).toEqual([
            'New',
            'Changed',
            'Removed',
            null
        ]);
        expect(items[2]).toHaveClass('is-removed');
        expect(screen.getByText('Otherwise').closest('.rule')).toHaveTextContent('New');
    });

    it('shows markup in a label as literal text and runs nothing', () => {
        renderRules({
            subject: '<b>bold</b>',
            rules: [{ when: '<img src=x onerror=alert(1)>', code: '<script>x</script>', result: '<i>no</i>' }]
        });
        expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
        expect(screen.getByText('<script>x</script>')).toBeInTheDocument();
        expect(document.querySelector('img, script, b, i')).toBeNull();
    });
});
