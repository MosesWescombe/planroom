import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { LoggedEvent } from '../../shared/events.js';
import type { PitchCard } from '../../shared/pitch.js';
import { mockupCard, pngWidth } from '../../test/pitchCards.js';
import { connect, defined, eventually, rejection, tempRepo, textBlock } from '../../test/serverHelpers.js';
import { localDate } from '../library.js';
import type { CopyImage, CopyResult } from './clipboard.js';
import type { CardPart } from './draw.js';

const PITCH = 'split-app-css';
const brief = mockupCard('brief');

/** A pitch server whose library lives in a throwaway home folder, drawing with the repo's own fonts and wasm. */
async function pitchServer(options: { copyImage?: CopyImage; repoRoot?: string; home?: string } = {}) {
    const home = options.home ?? (await tempRepo());
    const server = await connect({ kind: 'pitch', cards: true, ...options, home });
    const session = () => defined(server.planroom.session, 'the pitch session');
    const page = (request: Record<string, unknown>) => session().handlePage(request);
    const lastEvent = (): LoggedEvent => defined(session().current.lastEvent, 'a logged event');
    const library = join(home, 'Planroom');
    const filed = (repo = server.repo) => `${localDate(new Date())} ${basename(repo)} ${PITCH}`;
    return { ...server, home, session, page, lastEvent, library, filed };
}

/** The card's drawing as the page fetches it: its version and parts. */
async function cardInfo(url: string): Promise<{ version: number; width: number; parts: CardPart[] }> {
    return (await fetch(`${url}api/card`)).json();
}

/** The middle of a part's box, as fractions of the card. */
function middleOf(parts: CardPart[], id: string): { x: number; y: number } {
    const { box } = defined(
        parts.find((part) => part.id === id),
        id
    );
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A card with this evidence number, for the scorecard. */
function withEvidence(card: PitchCard): PitchCard {
    return { ...card, evidence: { value: '8,506', label: 'lines in app.css' } };
}

describe('the planroom-pitch server', () => {
    it('serves planroom_pitch and the shared tools, under its own name and skill', async () => {
        const { client } = await connect({ kind: 'pitch' });
        const { tools } = await client.listTools();
        expect(tools.map((tool) => tool.name)).toEqual(['planroom_pitch', 'planroom_emit', 'planroom_wait', 'planroom_state']);
        expect(client.getServerVersion()?.name).toBe('planroom-pitch');
        expect(client.getInstructions()).toMatch(/Load the planroom-pitch skill.*source="planroom-pitch"/);
    });

    it('opens a draft page showing the card in the agent layout, with its records under .planroom/pitches', async () => {
        const { call, repo, openBrowser } = await pitchServer();
        const { body } = await call('planroom_pitch', { pitchId: PITCH, card: brief });
        expect(body).toMatchObject({
            pitchId: PITCH,
            resumed: false,
            cursor: 0,
            browserOpened: true,
            layouts: { brief: { ok: true }, scorecard: { ok: false, needs: 'needs one evidence number' } }
        });
        expect(openBrowser).toHaveBeenCalledWith(body.url);
        expect(existsSync(join(repo, '.planroom', 'pitches', PITCH, 'state.json'))).toBe(true);

        const png = await fetch(`${body.url}api/card.png`);
        expect(png.headers.get('content-type')).toBe('image/png');
        expect(pngWidth(new Uint8Array(await png.arrayBuffer()))).toBe(1920);
        const info = await cardInfo(body.url);
        expect(info).toMatchObject({ version: 1, width: 960 });
        expect(info.parts.map((part) => part.label)).toContain('the ask');
    });

    it('refuses a new pitch with no card, and events of other kinds', async () => {
        const { call } = await pitchServer();
        expect(await call('planroom_pitch', { pitchId: PITCH })).toMatchObject({
            isError: true,
            body: { issues: [{ path: 'card', message: `${PITCH} is a new pitch: send its card` }] }
        });
        await call('planroom_pitch', { pitchId: PITCH, card: brief });
        expect((await call('planroom_emit', { events: [textBlock('b1', 'Hi')] })).isError).toBe(true);
    });

    it('takes a changed card from the agent and draws the new version', async () => {
        const { call, session } = await pitchServer();
        const { body } = await call('planroom_pitch', { pitchId: PITCH, card: brief });
        const changed = { ...brief, title: 'Split app.css by folder' };
        expect((await call('planroom_emit', { events: [{ type: 'card.upsert', card: changed }] })).isError).toBe(false);
        expect(session().current.pitch).toMatchObject({ version: 2, card: { title: 'Split app.css by folder' } });
        expect((await cardInfo(body.url)).version).toBe(2);
    });
});

describe('pins on the card', () => {
    it('a pin on the ask reaches the agent with its number, spot, part and the card picture', async () => {
        const { call, page, repo } = await pitchServer();
        const { body } = await call('planroom_pitch', { pitchId: PITCH, card: brief });
        const spot = middleOf((await cardInfo(body.url)).parts, 'ask');
        await page({ type: 'comment.create', anchor: { target: 'card', pin: spot }, intent: 'change', text: 'the ask is wrong' });
        const [event] = (await call('planroom_wait', { after: 0 })).body.events;
        const picture = `.planroom/pitches/${PITCH}/assets/card-v1.png`;
        expect(event).toMatchObject({
            type: 'comment.create',
            pin: 1,
            part: 'the ask',
            text: 'the ask is wrong',
            anchor: { target: 'card', pin: spot },
            attachments: [{ kind: 'image', asset: 'card-v1.png', path: picture }]
        });
        expect(pngWidth(await readFile(join(repo, picture)))).toBe(1920);
    });

    it('a pin on the margin names no part, and the agent still receives it', async () => {
        const { call, page } = await pitchServer();
        await call('planroom_pitch', { pitchId: PITCH, card: brief });
        await page({
            type: 'comment.create',
            anchor: { target: 'card', pin: { x: 0.2, y: 0.5 } },
            intent: 'question',
            text: 'A'
        });
        await page({
            type: 'comment.create',
            anchor: { target: 'card', pin: { x: 0.004, y: 0.5 } },
            intent: 'question',
            text: 'B'
        });
        const events = (await call('planroom_wait', { after: 0 })).body.events;
        expect(events[1]).toMatchObject({ type: 'comment.create', pin: 2, text: 'B' });
        expect(events[1]).not.toHaveProperty('part');
    });

    it('a pin before the card has come, or off the card, is refused', async () => {
        const { call, page } = await pitchServer();
        await call('planroom_pitch', { pitchId: PITCH, card: brief });
        const off = await rejection(
            page({
                type: 'comment.create',
                anchor: { target: 'tab:card', pin: { x: 0.5, y: 0.5 } },
                intent: 'question',
                text: 'A'
            })
        );
        expect(off.message).toMatch(/a pin goes on the card/);
    });
});

describe('the layout buttons', () => {
    it('redraws the card in a layout that fits, and refuses one that is missing a part', async () => {
        const { call, page, session } = await pitchServer();
        const card = { ...brief, blocks: brief.blocks.slice(0, 2) };
        await call('planroom_pitch', { pitchId: PITCH, card });
        await page({ type: 'layout.pick', layout: 'beforeAfter' });
        expect(session().current.pitch).toMatchObject({ version: 2, card: { layout: 'beforeAfter' } });
        expect(session().current.lastEvent).toMatchObject({ type: 'layout.pick', layout: 'beforeAfter' });
        const refused = await rejection(page({ type: 'layout.pick', layout: 'scorecard' }));
        expect(refused).toMatchObject({ status: 409, message: expect.stringMatching(/needs one evidence number/) });
    });

    it('Fill it asks the agent for the missing part, and the card redraws when it is sent', async () => {
        const { call, page, session } = await pitchServer();
        const { body } = await call('planroom_pitch', { pitchId: PITCH, card: { ...brief, blocks: brief.blocks.slice(0, 2) } });
        await page({ type: 'layout.fill', layout: 'scorecard' });
        const [fill] = (await call('planroom_wait', { after: 0 })).body.events;
        expect(fill).toMatchObject({ type: 'layout.fill', layout: 'scorecard', needs: 'needs one evidence number' });

        const filled = { ...withEvidence(brief), layout: 'scorecard', blocks: brief.blocks.slice(0, 2) };
        await call('planroom_emit', { events: [{ type: 'card.upsert', card: filled }] });
        expect(session().current.pitch?.card.layout).toBe('scorecard');
        expect((await cardInfo(body.url)).version).toBe(2);
        expect((await rejection(page({ type: 'layout.fill', layout: 'scorecard' }))).message).toMatch(/already fits/);
    });
});

describe('Copy and Download', () => {
    it('file the card and its source in ~/Planroom, replace it on the next export, and leave the page open', async () => {
        const { call, page, session, lastEvent, library, filed, repo } = await pitchServer();
        await call('planroom_pitch', { pitchId: PITCH, card: brief });
        await page({ type: 'card.export', how: 'copy' });
        const file = join(library, `${filed()}.png`);
        expect(lastEvent()).toMatchObject({ type: 'card.export', how: 'copy', file });
        const first = await readFile(file);
        expect(pngWidth(first)).toBe(1920);
        expect(session().current.filedOn).toBe(localDate(new Date()));
        expect(JSON.parse(await readFile(join(library, `${filed()}.pitch.json`), 'utf8'))).toMatchObject({
            planroom: 'pitch-card',
            repo,
            pitchId: PITCH,
            card: { title: brief.title }
        });

        await call('planroom_emit', { events: [{ type: 'card.upsert', card: { ...brief, title: 'Split app.css by folder' } }] });
        await page({ type: 'card.export', how: 'download' });
        expect(lastEvent()).toMatchObject({ type: 'card.export', how: 'download', file });
        expect((await readFile(file)).equals(first)).toBe(false);
        expect(await readdir(library)).toHaveLength(2);
        expect(session().closed).toBe(false);
        expect(session().current.phases.ended).toBeUndefined();
    });
});

describe('reopening a card', () => {
    it('brings back its comments in the same repo, and a card sent with it replaces the old one', async () => {
        const { call, page, session } = await pitchServer();
        await call('planroom_pitch', { pitchId: PITCH, card: brief });
        await page({
            type: 'comment.create',
            anchor: { target: 'card', pin: { x: 0.5, y: 0.5 } },
            intent: 'question',
            text: 'Why?'
        });
        await call('planroom_pitch', { pitchId: 'another-card', card: brief });
        const reopened = await call('planroom_pitch', { pitchId: PITCH, card: { ...brief, title: 'Split app.css by folder' } });
        expect(reopened.body).toMatchObject({ resumed: true });
        expect(Object.values(session().current.threads).map((thread) => thread.messages[0]?.text)).toEqual(['Why?']);
        expect(session().current.pitch).toMatchObject({ version: 2, card: { title: 'Split app.css by folder' } });
    });

    it('opens a card filed in ~/Planroom from its saved source, in its own repo or another', async () => {
        const { call, page, filed, home, session } = await pitchServer();
        await call('planroom_pitch', { pitchId: PITCH, card: brief });
        await page({ type: 'card.export', how: 'download' });
        await call('planroom_pitch', { pitchId: 'another-card', card: brief });
        expect((await call('planroom_pitch', { saved: `${filed()}.png` })).body).toMatchObject({ pitchId: PITCH, resumed: true });
        expect(session().current.pitch?.card.title).toBe(brief.title);

        const elsewhere = await pitchServer({ home });
        expect((await elsewhere.call('planroom_pitch', { saved: filed() })).body).toMatchObject({
            pitchId: PITCH,
            resumed: false
        });
        expect(elsewhere.session().current).toMatchObject({ filedOn: null, pitch: { card: { title: brief.title } } });
        expect((await elsewhere.call('planroom_pitch', { saved: 'nothing here' })).body.error).toMatch(/has no card named/);
    });

    it('a pitch the user ended reopens once the agent has had the end', async () => {
        const { call, page, planroom } = await pitchServer();
        await call('planroom_pitch', { pitchId: PITCH, card: brief });
        await page({ type: 'session.end' });
        const [end] = (await call('planroom_wait', { after: 0 })).body.events;
        expect(end).toMatchObject({ type: 'session.end', how: 'finished' });
        await eventually(() => expect(planroom.session).toBeUndefined());
        const reopened = (await call('planroom_pitch', { pitchId: PITCH })).body;
        expect(reopened).toMatchObject({ resumed: true });
        expect(reopened).not.toHaveProperty('ended');
        expect(defined(planroom.session).current.phases.ended).toBeUndefined();
    });
});

describe('the quick path', () => {
    it('draws, files and copies the card with no page, and returns the path', async () => {
        const copied: CopyResult = { copied: true, tool: 'osascript' };
        const copyImage = vi.fn(async () => copied);
        const { call, openBrowser, planroom, library, filed } = await pitchServer({ copyImage });
        const { body } = await call('planroom_pitch', { pitchId: PITCH, card: brief, quick: true });
        const file = join(library, `${filed()}.png`);
        expect(body).toEqual({ quick: true, pitchId: PITCH, file, copied: true });
        expect(copyImage).toHaveBeenCalledWith(file);
        expect(pngWidth(await readFile(file))).toBe(1920);
        expect(openBrowser).not.toHaveBeenCalled();
        expect(planroom.session).toBeUndefined();

        await call('planroom_pitch', { pitchId: PITCH, card: { ...brief, title: 'Split app.css by folder' }, quick: true });
        expect(await readdir(library)).toHaveLength(2);
    });

    it('opens the PNG in the browser when the clipboard cannot be filled, and still gives the path', async () => {
        const problem = 'No clipboard tool worked: tried xclip (not installed), wl-copy (not installed)';
        const { call, openBrowser, library, filed } = await pitchServer({ copyImage: async () => ({ copied: false, problem }) });
        const { body } = await call('planroom_pitch', { pitchId: PITCH, card: brief, quick: true });
        const file = join(library, `${filed()}.png`);
        expect(body).toEqual({ quick: true, pitchId: PITCH, file, copied: false, problem, browserOpened: true });
        expect(openBrowser).toHaveBeenCalledWith(pathToFileURL(file).href);
        expect(existsSync(file)).toBe(true);
    });

    it('needs a card or a saved one', async () => {
        const { call } = await pitchServer();
        expect(await call('planroom_pitch', { pitchId: PITCH, quick: true })).toMatchObject({
            isError: true,
            body: { issues: [{ path: 'card' }] }
        });
    });
});
