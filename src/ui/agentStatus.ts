import upperFirst from 'lodash/upperFirst';
import { isInfo } from '../shared/questions';
import type { AgentStatus } from '../shared/view';
import { useStalled } from './connection';
import { plural } from './format';
import { type Connection, deepEqual, useConnection, useSelector } from './store';

/** The look of each status: its colour in the top bar's pill and the feed's first row. */
export type StatusState = 'live' | 'editing' | 'working' | 'away' | 'reconnecting' | 'offline';

/** One status in words: what the pill and the feed's first row both say, and the pill's tooltip. */
export interface StatusWords {
    state: StatusState;
    label: string;
    /** Whether the agent is busy enough to animate. */
    busy: boolean;
    /** Whether the agent can hear the page now, so a reply can be on its way. */
    reachable: boolean;
    /** The tooltip, when the label needs saying more about. */
    detail?: string;
}

/** What the status needs beyond the stream and the agent: a read-only plan, a stalled stream, open questions. */
export interface StatusContext {
    viewOnly?: boolean;
    stalled?: boolean;
    /** Questions waiting for the user's answer: open ones, not info cards, which have nothing to answer. */
    open?: number;
}

/**
 * The page's one wording of where things stand, for the top bar's pill and the side panel's feed alike, so both say
 * the same thing in the same words: "Waiting for you · 3 to answer", "Working · 2 subagents", "Drafting the write-up",
 * "Agent away · 2 queued", "Reconnecting…", "Session ended".
 */
export function describeStatus(connection: Connection, agent: AgentStatus, context: StatusContext = {}): StatusWords {
    const quiet = { busy: false, reachable: false };
    if (connection === 'closed') return { ...quiet, state: 'offline', label: 'Session ended' };
    if (connection !== 'live')
        return context.stalled
            ? { ...quiet, state: 'reconnecting', label: "Planroom isn't answering" }
            : { ...quiet, state: 'reconnecting', label: 'Reconnecting…' };
    if (context.viewOnly) return { ...quiet, state: 'offline', label: 'Read-only' };
    const subagents = agent.subagents?.length ?? 0;
    if (agent.editing) return { state: 'editing', label: `Editing ${agent.editing}`, busy: true, reachable: true };
    // With subagents running, the server says "waiting on 2 subagents" unless the agent said what it is doing: the
    // agent is working either way, so its own words win and the server's become "Working · 2 subagents".
    if (subagents > 0 && (!agent.doing || /^waiting on /.test(agent.doing)))
        return { state: 'working', label: `Working · ${plural(subagents, 'subagent')}`, busy: true, reachable: true };
    if (agent.working) return { state: 'working', label: upperFirst(agent.doing ?? 'thinking'), busy: true, reachable: true };
    if (agent.mode === 'offline') {
        const queued = agent.queued ? plural(agent.queued, 'change') : 'what you send';
        return {
            ...quiet,
            state: 'away',
            label: agent.queued ? `Agent away · ${agent.queued} queued` : 'Agent away',
            detail: `The agent is not checking the page right now. It gets ${queued} when it next checks in.`
        };
    }
    return {
        state: 'live',
        label: context.open ? `Waiting for you · ${context.open} to answer` : 'Waiting for you',
        busy: false,
        reachable: true
    };
}

/** The page's status in words, live. */
export function useStatus(): StatusWords & { subagents: string[] } {
    const connection = useConnection();
    const stalled = useStalled();
    const agent = useSelector((view) => view.agent, deepEqual);
    const viewOnly = useSelector((view) => Boolean(view.viewOnly));
    const open = useSelector(
        (view) => Object.values(view.questions).filter((question) => question.status === 'open' && !isInfo(question)).length
    );
    return { ...describeStatus(connection, agent, { viewOnly, stalled, open }), subagents: agent.subagents ?? [] };
}

/** Whether the agent can hear the page now: the stream is live and the agent is checking in. */
export function useAgentReachable(): boolean {
    const connection = useConnection();
    const away = useSelector((view) => view.agent.mode === 'offline' && !view.agent.working);
    return connection === 'live' && !away;
}
