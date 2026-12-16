import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ZoomedContext } from '../components/ZoomView';
import { FigureScroll, overflowOf } from './scroller';

/** Give every element in jsdom, which lays nothing out, the given scroll and client widths. */
function stubWidths(scrollWidth: number, clientWidth: number): void {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => scrollWidth });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => clientWidth });
}

afterEach(() => {
    cleanup();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth');
    Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
});

describe('overflowOf', () => {
    it('says which edges hide content, ignoring a pixel of rounding', () => {
        expect(overflowOf(0, 400, 400)).toEqual({ start: false, end: false });
        expect(overflowOf(0, 401, 400)).toEqual({ start: false, end: false });
        expect(overflowOf(0, 600, 400)).toEqual({ start: false, end: true });
        expect(overflowOf(100, 600, 400)).toEqual({ start: true, end: true });
        expect(overflowOf(200, 600, 400)).toEqual({ start: true, end: false });
    });
});

describe('FigureScroll', () => {
    it('a picture that fits: drawn no smaller than 0.7 of its size, with no hint', () => {
        stubWidths(500, 500);
        const { container } = render(
            <FigureScroll width={600}>
                <svg aria-label="Flow" />
            </FigureScroll>
        );
        expect(container.querySelector('.figure-scroll-inner')).toHaveStyle({ minWidth: '420px' });
        expect(screen.queryByText(/open full screen to zoom/)).toBeNull();
        expect(screen.queryByRole('region')).toBeNull();
    });

    it('a picture wider than the room: scrolls sideways, fades its hidden edges and points to full screen', () => {
        stubWidths(600, 400);
        render(
            <FigureScroll width={600}>
                <svg aria-label="Flow" />
            </FigureScroll>
        );
        const scroller = screen.getByRole('region', { name: 'Picture, scrolls sideways' });
        expect(scroller).toHaveClass('fade-end');
        expect(scroller).not.toHaveClass('fade-start');
        expect(screen.getByText('Scroll sideways, or open full screen to zoom')).toBeInTheDocument();
        scroller.scrollLeft = 200;
        fireEvent.scroll(scroller);
        expect(scroller).toHaveClass('fade-start');
        expect(scroller).not.toHaveClass('fade-end');
    });

    it('inside a zoom view: adds nothing, so the picture draws at its own size', () => {
        stubWidths(600, 400);
        const { container } = render(
            <ZoomedContext.Provider value={true}>
                <FigureScroll width={600}>
                    <svg aria-label="Flow" />
                </FigureScroll>
            </ZoomedContext.Provider>
        );
        expect(container.querySelector('.figure-scroll')).toBeNull();
        expect(screen.getByLabelText('Flow')).toBeInTheDocument();
    });
});
