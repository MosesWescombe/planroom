import { useState } from 'react';
import { isInfo } from '../../shared/questions';
import { plural } from '../format';
import { DisabledReason, UnsavableDrafts, useGateDrafts, withDrafts } from '../interrogate/Gate';
import { QuestionGroups, QuestionsPage } from '../interrogate/Interrogate';
import { useReadOnly } from '../readOnly';
import { useSelector } from '../store';
import { quietly, useActions, useBusy } from '../ui';

/**
 * An ask's one control, docked at the foot of the question column: send the answers to the agent, which ends the ask.
 * It saves the drafts typed into open questions first, as each card's "Save answer" would, so a picked but unsaved
 * answer is sent too. With questions still unanswered after that it asks first. Hidden once the answers are sent.
 */
function SendAnswers() {
    const asked = useSelector((view) => Object.values(view.questions).some((question) => !isInfo(question)));
    const drafts = useGateDrafts();
    const readOnly = useReadOnly();
    const { send } = useActions();
    const [confirming, setConfirming] = useState(false);
    const [pitchCard, setPitchCard] = useState(false);
    const [busy, track] = useBusy();
    if (readOnly) return null;
    const saving = drafts.savable.length;
    const open = drafts.unresolved - saving;
    const reason = asked ? undefined : 'The agent has not asked anything yet';
    const sendAnswers = () =>
        quietly(
            track(
                (async () => {
                    await drafts.saveAll();
                    await send({ type: 'ask.done', pitchCard });
                })()
            ).then(() => setConfirming(false))
        );
    const tick = (
        <label className="check-row small">
            <input type="checkbox" checked={pitchCard} onChange={(event) => setPitchCard(event.target.checked)} />
            Also make a pitch card
        </label>
    );
    const note = <UnsavableDrafts drafts={drafts.unsavable} />;
    if (confirming) {
        return (
            <div className="phase-gate is-confirming">
                <div className="phase-gate-text">
                    <span className="small">
                        {saving ? `Save ${plural(saving, 'draft')} and send` : 'Send'} your answers with{' '}
                        {plural(open, 'question')} unanswered?
                    </span>
                    {note}
                </div>
                <div className="phase-gate-actions">
                    {tick}
                    <button type="button" className="button-text" onClick={() => setConfirming(false)}>
                        Cancel
                    </button>
                    <button type="button" className="button-primary" disabled={busy} onClick={sendAnswers}>
                        Send anyway
                    </button>
                </div>
            </div>
        );
    }
    return (
        <div className="phase-gate">
            <div className="phase-gate-text">{note}</div>
            <div className="phase-gate-actions">
                {tick}
                <DisabledReason id="send-answers-reason" reason={reason} />
                <button
                    type="button"
                    className="button-primary"
                    disabled={reason !== undefined || busy}
                    aria-describedby={reason ? 'send-answers-reason' : undefined}
                    onClick={() => (open > 0 ? setConfirming(true) : sendAnswers())}
                >
                    {withDrafts(saving, 'send answers')}
                </button>
            </div>
        </div>
    );
}

/**
 * An ask: questions an agent puts to the user mid-task, with no phases. The navigator, then the question and info cards
 * by group, and the button that sends the answers back.
 */
export function Ask() {
    const output = useSelector((view) => view.output);
    const empty = useSelector((view) => Object.keys(view.questions).length === 0);
    return (
        <QuestionsPage
            eyebrow="QUESTIONS FROM THE AGENT"
            head={
                <p className="lede">
                    Answer what you can, select any text to comment on it, or message the agent. Send your answers when you are
                    done
                    {output ? (
                        <>
                            , and they are also saved to <code>{output}</code>.
                        </>
                    ) : (
                        '.'
                    )}
                </p>
            }
            gate={<SendAnswers />}
        >
            <QuestionGroups scope={null} />
            {empty && <p className="muted">The agent is writing its questions. They appear here.</p>}
        </QuestionsPage>
    );
}
