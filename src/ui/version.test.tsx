import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VersionMismatch } from './connection';
import { PAGE_VERSION, setServerVersion, versionsDiffer } from './version';

describe('page and server versions', () => {
    afterEach(() => setServerVersion(undefined));

    it('differ only when the server says a version other than the page', () => {
        expect(versionsDiffer(undefined, '1.13.0')).toBe(false);
        expect(versionsDiffer('1.13.0', '1.13.0')).toBe(false);
        expect(versionsDiffer('1.12.0', '1.13.0')).toBe(true);
    });

    it('knows the version it was built from', () => {
        expect(PAGE_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    });

    it('warns when an older server serves a newer page, and says how to get the new server', () => {
        render(<VersionMismatch />);
        expect(screen.queryByRole('alert')).toBeNull();
        act(() => setServerVersion('1.12.0'));
        expect(screen.getByRole('alert')).toHaveTextContent(
            `This page is Planroom ${PAGE_VERSION}, but its server still runs 1.12.0, so some actions may fail.`
        );
        expect(screen.getByRole('alert')).toHaveTextContent('Reconnect Planroom with /mcp');
        act(() => setServerVersion(PAGE_VERSION));
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
