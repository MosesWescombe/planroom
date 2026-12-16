import { useEffect, useState } from 'react';
import { type BlockProps, ErrorCard } from './Block';
import { loadMermaid } from './mermaidLoader';
import { FigureScroll } from './scroller';

let renderCount = 0;

/** A CSS custom property's current value on the root element, trimmed. */
function cssVar(name: string): string {
    return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}

/** The theme applied to the page, re-read when the theme switch changes it. */
function useThemeName(): string | undefined {
    const [theme, setTheme] = useState(() => document.documentElement.dataset.theme);
    useEffect(() => {
        const observer = new MutationObserver(() => setTheme(document.documentElement.dataset.theme));
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        return () => observer.disconnect();
    }, []);
    return theme;
}

/**
 * The natural width of a drawn Mermaid SVG, from its root `viewBox`, or undefined when it has none to read. Mermaid
 * writes the viewBox as `min-x min-y width height`.
 */
export function svgViewBoxWidth(svg: string): number | undefined {
    const viewBox = /<svg\b[^>]*?\sviewBox="([^"]*)"/i.exec(svg)?.[1];
    const width = Number(viewBox?.trim().split(/[\s,]+/)[2]);
    return Number.isFinite(width) && width > 0 ? width : undefined;
}

/**
 * The Mermaid fallback, loaded lazily and run with `securityLevel: 'strict'`, which
 * sanitizes its SVG output and disables click handlers and HTML labels. It is the
 * only block whose markup is not built by the page's own components. A source Mermaid cannot draw shows the
 * blocks' error card, with Ask agent to fix. Like the page's own diagrams, a drawn diagram never shrinks below the
 * smallest readable share of its natural width: past that it scrolls sideways.
 */
export default function MermaidBlock({ id, config, placement }: BlockProps<'mermaid'>) {
    const theme = useThemeName();
    const [state, setState] = useState<{ svg?: string; error?: string }>({});
    useEffect(() => {
        let live = true;
        renderCount += 1;
        const renderId = `mermaid-${renderCount}`;
        loadMermaid()
            .then(async (mermaid) => {
                mermaid.initialize({
                    startOnLoad: false,
                    securityLevel: 'strict',
                    // Throw on a bad source instead of drawing Mermaid's own error picture into the page.
                    suppressErrorRendering: true,
                    theme: 'base',
                    fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                    themeVariables: {
                        background: cssVar('surface'),
                        primaryColor: cssVar('accent-soft'),
                        primaryBorderColor: cssVar('accent'),
                        primaryTextColor: cssVar('ink'),
                        lineColor: cssVar('ink'),
                        textColor: cssVar('ink'),
                        secondaryColor: cssVar('sunken'),
                        tertiaryColor: cssVar('paper')
                    }
                });
                const { svg } = await mermaid.render(renderId, config.source);
                if (live) setState({ svg });
            })
            .catch((error: unknown) => {
                // Mermaid draws in a `d<id>` wrapper on the body and skips removing it on some failures.
                document.getElementById(`d${renderId}`)?.remove();
                if (live) setState({ error: error instanceof Error ? error.message : 'Mermaid could not render this source' });
            });
        return () => {
            live = false;
        };
    }, [config.source, theme]);

    // The same card as any block that fails to draw, so the agent can be asked to fix the source in one click.
    if (state.error) {
        return (
            <ErrorCard
                block={{ id, type: 'mermaid', config: { source: config.source } }}
                issues={[{ path: '', message: state.error }]}
                placement={placement}
                thrown={state.error.slice(0, 2000)}
            />
        );
    }
    if (!state.svg) return <div className="block-loading">Drawing…</div>;
    // Mermaid's own output, sanitized by Mermaid in strict mode: the one block the page does not build itself.
    // biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid sanitizes its own SVG in strict mode.
    const output = <div className="mermaid-output" dangerouslySetInnerHTML={{ __html: state.svg }} />;
    const width = svgViewBoxWidth(state.svg);
    return width === undefined ? output : <FigureScroll width={width}>{output}</FigureScroll>;
}
