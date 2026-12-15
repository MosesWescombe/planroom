import type { JSXNode } from 'satori/jsx';
import type { Layout } from '../../../shared/pitch.js';
import type { LayoutProps } from '../frame.js';
import { Banner } from './banner.js';
import { BeforeAfter } from './beforeAfter.js';
import { Brief } from './brief.js';
import { Scorecard } from './scorecard.js';

/**
 * The layout registry (Strategy): each layout is a pure function from a card to its drawing, picked by the card's
 * `layout`. A new layout is one more entry here and one more name in `LAYOUTS`.
 */
export const LAYOUT_DRAWINGS: Record<Layout, (props: LayoutProps) => JSXNode> = {
    brief: Brief,
    beforeAfter: BeforeAfter,
    scorecard: Scorecard,
    banner: Banner
};
