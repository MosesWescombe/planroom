import { useEffect, useState } from 'react';

/**
 * The part of the page being read, for a rail to mark with `aria-current`: of the elements with the given ids, the
 * first in document order that crosses the top band of the screen. It keeps the last one while none does, such as
 * in a long section between headings. Undefined before any has been seen, or where IntersectionObserver is missing.
 */
export function useScrollSpy(elementIds: readonly string[]): string | undefined {
    const [current, setCurrent] = useState<string>();
    const key = elementIds.join(' ');
    // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `elementIds`, which may be new on every render
    useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') return;
        const visible = new Set<string>();
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) visible.add(entry.target.id);
                    else visible.delete(entry.target.id);
                }
                const first = elementIds.find((id) => visible.has(id));
                if (first !== undefined) setCurrent(first);
            },
            // The top 40% of the screen: a heading counts as read once it reaches there, not when it first peeks in.
            { rootMargin: '0px 0px -60% 0px' }
        );
        for (const id of elementIds) {
            const element = document.getElementById(id);
            if (element) observer.observe(element);
        }
        return () => observer.disconnect();
    }, [key]);
    return current;
}
