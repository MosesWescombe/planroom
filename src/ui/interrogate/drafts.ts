import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { type Answer, answer, answerProblem, type QuestionRecord } from '../../shared/questions';
import { readJson, writeJson } from '../local';

/**
 * An answer being written: kept in this browser only, never sent until saved. Its text and note are not capped as a
 * saved answer's are, so a draft keeps whatever was typed; `lengthProblem` says when it is too long to save.
 */
export const draftSchema = answer.extend({
    text: z.string().optional(),
    note: z.string().optional(),
    editing: z.boolean().optional()
});
export type AnswerDraft = z.infer<typeof draftSchema>;

/** The localStorage key a question's draft answer is kept under, on the page with `storageScope` `scope`. */
export function draftKey(scope: string, questionId: string): string {
    return `planroom:${scope}:draft:${questionId}`;
}

/** A question's stored draft answer, or an empty draft when none is stored or it no longer parses. */
export function loadDraft(scope: string, questionId: string): AnswerDraft {
    return draftSchema.safeParse(readJson(draftKey(scope, questionId))).data ?? {};
}

/** Whether the draft holds anything the user chose or typed. */
export function hasContent(draft: AnswerDraft): boolean {
    return (
        draft.choice !== undefined || Boolean(draft.choices?.length) || Boolean(draft.text?.trim()) || Boolean(draft.note?.trim())
    );
}

/** The draft without the picks the question no longer offers. An assumption's "holds" is not an option, so it stays. */
export function withoutRemovedPicks(question: Pick<QuestionRecord, 'input' | 'options'>, draft: AnswerDraft): AnswerDraft {
    if (question.input === 'assumption') return draft;
    const ids = new Set((question.options ?? []).map((option) => option.id));
    const choice = draft.choice !== undefined && ids.has(draft.choice) ? draft.choice : undefined;
    const choices = draft.choices?.filter((id) => ids.has(id));
    return choice === draft.choice && choices?.length === draft.choices?.length ? draft : { ...draft, choice, choices };
}

/** The answer a draft would save. */
export function toAnswer(draft: AnswerDraft): Answer {
    const { choice, choices, text, note } = draft;
    return {
        ...(choice !== undefined ? { choice } : {}),
        ...(choices?.length ? { choices } : {}),
        ...(text?.trim() ? { text: text.trim() } : {}),
        ...(note?.trim() ? { note: note.trim() } : {})
    };
}

/** Why a draft is too long to save as an answer, or null when it fits. */
export function lengthProblem(draft: AnswerDraft): string | null {
    const issue = answer.safeParse(toAnswer(draft)).error?.issues[0];
    if (issue?.code !== 'too_big') return null;
    return `the ${issue.path[0] === 'note' ? 'note' : 'answer'} is over the ${issue.maximum}-character limit`;
}

/**
 * Who hears that a draft changed (the observer pattern): a gate that counts the drafts it would save, and a card whose
 * draft was saved for it by a gate. `external` is true when the change did not come from the card's own input.
 */
type DraftListener = (key: string, external: boolean) => void;
const listeners = new Set<DraftListener>();
let version = 0;

/** Hear every draft change, until the returned function is called. */
export function subscribeDrafts(listener: DraftListener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** A number that changes whenever any draft does, for `useSyncExternalStore`. */
export function draftsVersion(): number {
    return version;
}

/** Tell every listener that the draft under `key` changed. */
function notify(key: string, external: boolean): void {
    version += 1;
    for (const listener of listeners) listener(key, external);
}

/** Forget a question's draft from outside its card, once a gate saved it; the card, if shown, empties its own copy. */
export function forgetDraft(scope: string, questionId: string): void {
    const key = draftKey(scope, questionId);
    writeJson(key, undefined);
    notify(key, true);
}

/** A question's local draft, written through to localStorage so it survives a reload. */
export function useDraft(scope: string, questionId: string): [AnswerDraft, (next: AnswerDraft) => void, () => void] {
    const [draft, setDraftState] = useState<AnswerDraft>(() => loadDraft(scope, questionId));
    const setDraft = useCallback(
        (next: AnswerDraft) => {
            setDraftState(next);
            const key = draftKey(scope, questionId);
            writeJson(key, hasContent(next) || next.editing ? next : undefined);
            notify(key, false);
        },
        [scope, questionId]
    );
    // A gate that saved this draft forgets it in storage; the card follows.
    useEffect(
        () =>
            subscribeDrafts((key, external) => {
                if (external && key === draftKey(scope, questionId)) setDraftState(loadDraft(scope, questionId));
            }),
        [scope, questionId]
    );
    const clear = useCallback(() => setDraft({}), [setDraft]);
    return [draft, setDraft, clear];
}

/** Statuses whose card shows its inputs, so a draft typed there can be saved. */
const ANSWERABLE: ReadonlySet<QuestionRecord['status']> = new Set(['open', 'needs-review']);

/** A draft a gate can save for the user: the question and the answer its card's "Save answer" would send. */
export interface SavableDraft {
    question: QuestionRecord;
    answer: Answer;
}

/** A draft a gate cannot save, and why in words, so it is reported rather than dropped. */
export interface UnsavableDraft {
    question: QuestionRecord;
    problem: string;
}

/**
 * The drafts typed into `questions` but not saved, split into those a gate can save as the card would and those it
 * cannot: too long, not yet a whole answer, or the directions pick, which changes the stage and so is saved only from
 * its own card. Questions whose card shows no inputs (being written, in conflict, resolved) are skipped.
 */
export function pendingDrafts(
    scope: string,
    questions: readonly QuestionRecord[]
): { savable: SavableDraft[]; unsavable: UnsavableDraft[] } {
    const savable: SavableDraft[] = [];
    const unsavable: UnsavableDraft[] = [];
    for (const question of questions) {
        if (!ANSWERABLE.has(question.status)) continue;
        const draft = withoutRemovedPicks(question, loadDraft(scope, question.id));
        if (!hasContent(draft)) continue;
        const value = toAnswer(draft);
        const problem =
            question.input === 'directions'
                ? 'save it on its card to investigate those directions'
                : (lengthProblem(draft) ?? answerProblem(question, value));
        if (problem === null) savable.push({ question, answer: value });
        else unsavable.push({ question, problem });
    }
    return { savable, unsavable };
}
