import { Fragment, useCallback, useSyncExternalStore } from 'react';
import { phase1Gate } from '../../shared/derive';
import { QuestionLink } from '../components/LinkedText';
import { plural } from '../format';
import { storageScope } from '../local';
import { deepEqual, useSelector } from '../store';
import { useActions } from '../ui';
import { draftsVersion, forgetDraft, pendingDrafts, type SavableDraft, subscribeDrafts, type UnsavableDraft } from './drafts';

// The pieces the question gates share (Finish phase 1, Go ahead, Goals agreed and an ask's Send answers): the drafts
// they save on their way, their labels, and the reasons shown beside them.

/** What a gate knows about the unsaved drafts in the questions it counts. */
export interface GateDrafts {
    /** How many questions the gate counts as unresolved before any draft is saved. */
    unresolved: number;
    /** The drafts the gate saves on its way, as each card's "Save answer" would. */
    savable: SavableDraft[];
    /** The drafts it cannot save, reported to the user and left as they are. */
    unsavable: UnsavableDraft[];
    /** Save every savable draft in turn, forgetting each once the server has it. Rejects at the first that fails. */
    saveAll: () => Promise<void>;
}

/**
 * The unsaved drafts in the questions a gate counts: the shared ones, plus `direction`'s own when it goes ahead with
 * one. A draft that would save counts as answered, so the gate neither carries it as an assumption nor sends it empty.
 * It re-reads the drafts whenever a card changes one.
 */
export function useGateDrafts(direction?: string): GateDrafts {
    const scope = useSelector(storageScope);
    const questions = useSelector((view) => phase1Gate(view, direction).unresolved, deepEqual);
    // Drafts live in localStorage, outside the store: this re-renders the gate when one changes.
    useSyncExternalStore(subscribeDrafts, draftsVersion);
    const { savable, unsavable } = pendingDrafts(scope, questions);
    const { send } = useActions();
    const ids = savable.map(({ question }) => question.id).join(' ');
    // biome-ignore lint/correctness/useExhaustiveDependencies: `ids` stands for `savable`, which is new on every render
    const saveAll = useCallback(async () => {
        for (const { question, answer } of savable) {
            await send({ type: 'answer.submit', questionId: question.id, version: question.contentVersion, answer });
            forgetDraft(scope, question.id);
        }
    }, [ids, scope, send]);
    return { unresolved: questions.length, savable, unsavable, saveAll };
}

/** A gate's label with the drafts it saves first: "Save 3 drafts and send", or "Send" with none. */
export function withDrafts(drafts: number, action: string, interrupt = false): string {
    const first = [interrupt && 'interrupt', drafts > 0 && `save ${plural(drafts, 'draft')}`].filter(Boolean).join(', ');
    const label = first ? `${first} and ${action}` : action;
    return label.charAt(0).toUpperCase() + label.slice(1);
}

/** The drafts a gate cannot save, each with why, so the user can fix them; they stay open. */
export function UnsavableDrafts({ drafts }: { drafts: readonly UnsavableDraft[] }) {
    if (drafts.length === 0) return null;
    return (
        <p className="small phase-gate-note">
            {drafts.length === 1
                ? 'A draft is not saved, so it stays open: '
                : `${drafts.length} drafts are not saved, so they stay open: `}
            {drafts.map(({ question, problem }, index) => (
                <Fragment key={question.id}>
                    {index > 0 && '; '}
                    <QuestionLink id={question.id} /> ({problem})
                </Fragment>
            ))}
            .
        </p>
    );
}

/** Why a gate's button is disabled, shown beside it; the button names `id` as its description. */
export function DisabledReason({ id, reason }: { id: string; reason: string | undefined }) {
    if (!reason) return null;
    return (
        <span id={id} className="small muted phase-gate-reason">
            {reason}
        </span>
    );
}
