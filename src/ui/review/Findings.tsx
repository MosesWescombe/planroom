import { createContext, type KeyboardEvent, memo, useContext, useEffect, useRef, useState } from 'react';
import { barConfig, fileTreeConfig, riskMatrixConfig } from '../../shared/blocks';
import {
    byCreation,
    type ChangedFile,
    type CodeAnchor,
    commentBody,
    describeCodeAnchor,
    findingsUnlocked,
    hostOf,
    type ItemKind,
    type ItemRecord,
    itemCreated,
    noAiReview,
    placement,
    type RoundRecord,
    roundItems,
    SEVERITIES
} from '../../shared/review';
import { fetchDiff } from '../api';
import { BlockView } from '../blocks/Block';
import { type CodeRow, CodeViewer } from '../code/CodeViewer';
import { resolveLanguage } from '../code/highlight';
import { commentOnWhole } from '../comments/composer';
import { CheckIcon, LockIcon } from '../components/icons';
import { InlineMarkdown, Markdown, plainTitle, TitleMarkdown } from '../components/Markdown';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { Modal } from '../components/Modal';
import { Rail } from '../components/Rail';
import { RailEntryText } from '../components/RailEntry';
import { buildTree, commonRoot, type Folder } from '../fileTree';
import { plural } from '../format';
import { storageScope } from '../local';
import { useReadOnly } from '../readOnly';
import { deepEqual, useRecord, useSelector } from '../store';
import { confirmDiscard, loadTextDraft, useTextDraft } from '../textDraft';
import { quietly, useActions, useBusy } from '../ui';
import { useViewed } from '../viewed';
import { BitbucketComment, CommentEditor, ContextFold } from './BitbucketComment';
import { useIsCurrentRound, useShownRound } from './hooks';

/** What each kind of finding is called. */
export const KIND_NAMES: Record<ItemKind, string> = {
    issue: 'Issue',
    opinion: 'Design opinion',
    question: 'Question for the author',
    followup: 'Follow-up'
};

/** The verb a reaction reads as. */
const DONE: Record<string, string> = { agree: 'You agreed', reword: 'You reworded it', reject: 'You rejected it' };

/** What the Review tab's triage hears from each finding, and asks of it: open its rewording. */
interface Triage {
    /** A finding was reacted to from its card, so focus can move on to the next without one. */
    reacted: (id: string) => void;
    /** The finding whose rewording the W key opened, once per press. */
    rewording?: { id: string; press: number };
}

const TriageContext = createContext<Triage>({ reacted: () => undefined });

/** The box a reaction has open: the rewording, or the optional reason for a rejection. */
type ReactionBox = 'reword' | 'reason';

/**
 * Agree, Reword or Reject a finding, or ask the agent about it first in a thread. Agree queues its draft, Reword the
 * reviewer's text, and Reject nothing, at once, with an optional reason for the agent added before or after. The text
 * typed in either box is kept in this browser until it is sent, so switching tab loses nothing, and a box left with
 * text in it opens again.
 */
function Reaction({ item }: { item: ItemRecord }) {
    const reaction = useSelector((view) => view.reactions[item.id], deepEqual);
    const posted = useSelector((view) => view.review?.rounds.at(-1)?.posts[`item:${item.id}`]?.id !== undefined);
    const current = useSelector((view) => view.review?.rounds.at(-1)?.n === item.round);
    const scope = useSelector(storageScope);
    const readOnly = useReadOnly();
    const { send } = useActions();
    const triage = useContext(TriageContext);
    const [busy, track] = useBusy();
    const keys = { reword: `reword:${item.id}`, reason: `reject:${item.id}` };
    const starts = { reword: reaction?.text ?? item.draft, reason: reaction?.reason ?? '' };
    const [text, setText, clearText] = useTextDraft(keys.reword, starts.reword);
    const [reason, setReason, clearReason] = useTextDraft(keys.reason, starts.reason);
    const [box, setBox] = useState<ReactionBox | undefined>(() =>
        loadTextDraft(scope, keys.reword) !== undefined
            ? 'reword'
            : loadTextDraft(scope, keys.reason) !== undefined
              ? 'reason'
              : undefined
    );
    const [focus, setFocus] = useState(false);
    /** What the open box holds that is not sent yet: nothing while it still shows what it opened with. */
    const unsent =
        box === 'reword'
            ? text === starts.reword
                ? ''
                : text
            : box === 'reason'
              ? reason === starts.reason
                  ? ''
                  : reason
              : '';
    /** Close the open box, after asking when it holds unsent text; false when the reviewer keeps it. */
    const close = (): boolean => {
        if (!confirmDiscard(unsent)) return false;
        if (box === 'reword') clearText();
        if (box === 'reason') clearReason();
        setBox(undefined);
        return true;
    };
    /** Open `next`, starting from the latest reaction unless a draft of it is kept. */
    const open = (next: ReactionBox) => {
        if (box && box !== next && !close()) return;
        if (next === 'reword' && loadTextDraft(scope, keys.reword) === undefined) setText(starts.reword);
        if (next === 'reason' && loadTextDraft(scope, keys.reason) === undefined) setReason(starts.reason);
        setFocus(true);
        setBox(next);
    };
    // The W key on the Review tab opens this finding's rewording.
    // biome-ignore lint/correctness/useExhaustiveDependencies: only a new press opens it
    useEffect(() => {
        if (triage.rewording?.id === item.id) open('reword');
    }, [triage.rewording]);
    const react = (request: { verdict: 'agree' | 'reword' | 'reject'; text?: string; reason?: string }) =>
        quietly(
            track(send({ type: 'item.react', itemId: item.id, ...request })).then(() => {
                if (request.verdict === 'reword') clearText();
                if (request.reason !== undefined) clearReason();
                setBox(undefined);
                triage.reacted(item.id);
            })
        );
    /** The chosen reaction's button stands out. */
    const look = (verdict: string) =>
        reaction?.verdict === verdict ? 'button-primary button-small' : 'button-secondary button-small';
    const status = reaction && (
        <div className={`reaction-status is-${reaction.verdict}`} role="status">
            <CheckIcon />
            <span>
                {DONE[reaction.verdict]}
                {reaction.verdict === 'reject' && reaction.reason ? (
                    <>
                        {': '}
                        <InlineMarkdown source={reaction.reason} />
                    </>
                ) : (
                    '.'
                )}
            </span>
            {reaction.itemVersion < item.version && <span className="chip chip-attention">changed since you reacted</span>}
        </div>
    );
    if (readOnly || !current || posted) return status ?? null;
    const rejected = reaction?.verdict === 'reject';
    /** Escape closes the open box, after asking when it holds unsent text. */
    const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
    };
    return (
        <div className="reaction">
            {status}
            <div className="row reaction-buttons">
                <button
                    type="button"
                    className={look('agree')}
                    aria-pressed={reaction?.verdict === 'agree'}
                    disabled={busy}
                    onClick={() => react({ verdict: 'agree' })}
                >
                    Agree
                </button>
                <button
                    type="button"
                    className={look('reword')}
                    aria-pressed={reaction?.verdict === 'reword'}
                    aria-expanded={box === 'reword'}
                    onClick={() => (box === 'reword' ? close() : open('reword'))}
                >
                    Reword
                </button>
                <button
                    type="button"
                    className={look('reject')}
                    aria-pressed={rejected}
                    disabled={busy}
                    onClick={() => react({ verdict: 'reject', ...(reaction?.reason ? { reason: reaction.reason } : {}) })}
                >
                    Reject
                </button>
                {box !== 'reason' && (
                    <button type="button" className="button-link small" aria-expanded={false} onClick={() => open('reason')}>
                        {rejected && reaction.reason ? 'Change the reason' : 'Add a reason (optional)'}
                    </button>
                )}
                <button
                    type="button"
                    className="button-link"
                    onClick={(event) => commentOnWhole(`item:${item.id}`, 'question', event.currentTarget)}
                >
                    Ask the agent
                </button>
            </div>
            {box === 'reword' && (
                <form
                    className="reaction-form"
                    onKeyDown={onKeyDown}
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (text.trim()) react({ verdict: 'reword', text });
                    }}
                >
                    <CommentEditor
                        id={`reword-${item.id}`}
                        label="The comment in your words"
                        value={text}
                        signed
                        autoFocus={focus}
                        onChange={setText}
                    />
                    <div className="row">
                        <button type="submit" className="button-primary button-small" disabled={busy || !text.trim()}>
                            Use my wording
                        </button>
                        <button type="button" className="button-text" onClick={close}>
                            Cancel
                        </button>
                    </div>
                </form>
            )}
            {box === 'reason' && (
                <form
                    className="reaction-form"
                    onKeyDown={onKeyDown}
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (reason.trim()) react({ verdict: 'reject', reason });
                    }}
                >
                    <label className="field-label" id={`reject-${item.id}-label`} htmlFor={`reject-${item.id}`}>
                        Why you reject it, if you want to say. The agent reads it and may soften related findings.
                    </label>
                    <MarkdownEditor
                        id={`reject-${item.id}`}
                        labelId={`reject-${item.id}-label`}
                        rows={2}
                        value={reason}
                        autoFocus={focus}
                        onChange={setReason}
                    />
                    <div className="row">
                        <button type="submit" className="button-primary button-small" disabled={busy || !reason.trim()}>
                            {rejected ? 'Save the reason' : 'Reject with this reason'}
                        </button>
                        <button type="button" className="button-text" onClick={close}>
                            Cancel
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}

/** What a minor test finding always says: the reviewer may turn it down to keep the code small. */
export const MINOR_TEST_NOTE = 'A minor test: you may reject it to keep the change smaller.';

/** Whether `item` is a minor test finding: a nice-to-have test from the tests reviewer. */
export function isMinorTest(item: Pick<ItemRecord, 'dimension' | 'severity'>): boolean {
    return item.dimension === 'tests' && item.severity === 'minor';
}

/** A labelled piece of a finding, in Markdown. */
function Part({ label, text }: { label: string; text: string | undefined }) {
    if (!text) return null;
    return (
        <div className="finding-part">
            <span className="small strong">{label}</span>
            <div className="prose">
                <Markdown source={text} />
            </div>
        </div>
    );
}

/** Where a finding sits in the code, which opens its file's diff over the page at the finding's lines. */
function AnchorLink({ item, anchor }: { item: ItemRecord; anchor: CodeAnchor }) {
    const [open, setOpen] = useState(false);
    const where = describeCodeAnchor(anchor);
    return (
        <>
            <button
                type="button"
                className="finding-anchor"
                aria-label={`Show the change at ${where}`}
                title="Show the change"
                onClick={() => setOpen(true)}
            >
                <code>{where}</code>
            </button>
            {open && (
                <Modal label={`The change at ${where}`} onClose={() => setOpen(false)} className="dialog dialog-wide">
                    <h2 className="dialog-title">The change it sits on</h2>
                    <FileDiff round={item.round} path={anchor.file} items={[item]} focus={item.id} />
                </Modal>
            )}
        </>
    );
}

/**
 * The comment a finding drafts, opened over the page as its host will show it once agreed: placed as posting places it,
 * so on Bitbucket a range opens with its lines and a line off its diff becomes a comment on the file quoting it.
 */
function DraftPreview({ item }: { item: ItemRecord }) {
    const [open, setOpen] = useState(false);
    const index = useSelector((view) => view.review?.rounds.find((round) => round.n === item.round)?.index);
    const anyLine = useSelector((view) => (view.review ? hostOf(view.review.target)?.anyLine : undefined));
    const { placed, opening } = placement(index, item.anchor, item.code, anyLine);
    return (
        <>
            <button type="button" className="button-link small finding-draft" onClick={() => setOpen(true)}>
                See the comment it drafts
            </button>
            {open && (
                <Modal label={`The comment ${item.id} drafts`} onClose={() => setOpen(false)} className="dialog dialog-wide">
                    <h2 className="dialog-title">The comment it drafts</h2>
                    <BitbucketComment round={item.round} anchor={placed} body={commentBody(`${opening}${item.draft}`, true)} />
                </Modal>
            )}
        </>
    );
}

/**
 * One finding: its kind, severity and confidence, what it says, where it sits, the blocks that give it context, the
 * comment it drafts, and its reaction. With `fold`, a finding reacted to folds to its title and reaction until opened;
 * it opens again when the agent changes it since.
 */
const Finding = memo(function Finding({ id, fold }: { id: string; fold?: boolean }) {
    const item = useRecord('items', id);
    const reaction = useSelector((view) => view.reactions[id], deepEqual);
    const [expanded, setExpanded] = useState<boolean>();
    const earlier = useSelector((view) => {
        const replyTo = view.items[id]?.replyTo;
        return replyTo ? view.review?.rounds.at(-1)?.earlier[replyTo]?.post.body : undefined;
    });
    const ref = useRef<HTMLElement>(null);
    useViewed(`item:${id}`, ref);
    if (!item) return null;
    const foldable = Boolean(fold && reaction && reaction.itemVersion >= item.version);
    const open = !foldable || (expanded ?? false);
    return (
        <article
            ref={ref}
            id={`item-${id}`}
            className={`finding is-${item.kind}${item.severity ? ` is-${item.severity}` : ''}${open ? '' : ' is-folded'}`}
            data-anchor-target={`item:${id}`}
        >
            <div className="finding-meta">
                <span className="badge badge-kind">{KIND_NAMES[item.kind]}</span>
                {item.severity && <span className={`badge severity-${item.severity}`}>{item.severity}</span>}
                {item.dimension && <span className="chip">{item.dimension}</span>}
                <span className="small muted">{Math.round(item.confidence * 100)}% confidence</span>
                <span className="mono small muted">{item.id}</span>
                {!open && reaction && <span className="chip">{DONE[reaction.verdict]}</span>}
                {foldable && (
                    <button
                        type="button"
                        className="button-link small finding-toggle"
                        aria-expanded={open}
                        aria-controls={`item-${id}-body`}
                        onClick={() => setExpanded(!open)}
                    >
                        {open ? 'Hide' : 'Show'}
                    </button>
                )}
            </div>
            <h3 className="finding-title">
                <TitleMarkdown source={item.title} />
            </h3>
            {open && (
                <div className="finding-body" id={`item-${id}-body`}>
                    {isMinorTest(item) && (
                        <p className="finding-note small" role="note">
                            {MINOR_TEST_NOTE}
                        </p>
                    )}
                    {item.anchor && <AnchorLink item={item} anchor={item.anchor} />}
                    <div className="prose">
                        <Markdown source={item.body} />
                    </div>
                    {item.blocks && item.blocks.length > 0 && (
                        <ContextFold label="Context" className="finding-part">
                            {item.blocks.map((block, index) => (
                                <BlockView
                                    key={index}
                                    block={{ ...block, id: `${item.id}-context-${index}` }}
                                    placement="question"
                                />
                            ))}
                        </ContextFold>
                    )}
                    {earlier && <Part label="Replying to your earlier comment" text={earlier} />}
                    <Part label="Evidence" text={item.evidence} />
                    <Part label="Suggested fix" text={item.suggestion} />
                    {item.likelihood !== undefined && item.impact !== undefined && (
                        <span className="small muted">
                            Likelihood {item.likelihood} of 3 · impact {item.impact} of 3
                        </span>
                    )}
                    <Part label="Reasoning" text={item.reasoning} />
                    <Part label="The alternative weighed" text={item.alternative} />
                    <DraftPreview item={item} />
                    <Reaction item={item} />
                </div>
            )}
        </article>
    );
});

/** Whether `row` is the line a comment on `anchor` sits under: the last line of its range, on its side. */
export function underRow(anchor: CodeAnchor | undefined, row: CodeRow): boolean {
    if (!anchor?.start) return false;
    const line = anchor.end ?? anchor.start;
    return anchor.side === 'old'
        ? row.kind !== 'add' && row.kind !== 'gone' && row.oldNumber === line
        : row.kind !== 'remove' && row.kind !== 'gone' && row.number === line;
}

/** Whether a comment on `anchor` is on the whole of `file` rather than on lines of it. */
export function onWholeFile(anchor: CodeAnchor | undefined, file: string): boolean {
    return anchor?.file === file && anchor.start === undefined;
}

/** The findings on `file` whose comment sits under `row`. */
export function findingsOnRow(items: readonly ItemRecord[], file: string, row: CodeRow): ItemRecord[] {
    return items.filter((item) => item.anchor?.file === file && underRow(item.anchor, row));
}

/** Scroll a finding's card into the middle of the view once it renders. */
const scrollToCard = (node: HTMLElement | null) => node?.scrollIntoView?.({ block: 'center' });

/**
 * Findings as cards under a line, each opening its finding: over the page when `inPlace`, so the reader stays where
 * they are, else in the Review tab. The `focus` finding's card is scrolled to once it renders.
 */
export function FindingCards({ items, focus, inPlace }: { items: ItemRecord[]; focus?: string; inPlace?: boolean }) {
    const { goTo } = useActions();
    const [open, setOpen] = useState<string>();
    const shown = items.find((item) => item.id === open);
    return (
        <>
            {items.map((item) => (
                <button
                    key={item.id}
                    ref={item.id === focus ? scrollToCard : undefined}
                    type="button"
                    className="diff-card"
                    onClick={() => (inPlace ? setOpen(item.id) : goTo(`item:${item.id}`))}
                >
                    <span className="badge badge-kind">{KIND_NAMES[item.kind]}</span>
                    {item.severity && <span className={`badge severity-${item.severity}`}>{item.severity}</span>}
                    <span className="strong">
                        <TitleMarkdown source={item.title} />
                    </span>
                </button>
            ))}
            {shown && (
                <Modal label={plainTitle(shown.title)} onClose={() => setOpen(undefined)} className="dialog-wide dialog-finding">
                    <Finding id={shown.id} />
                </Modal>
            )}
        </>
    );
}

/**
 * A changed file's diff, fetched when opened, with the findings on it as cards under their lines. The `focus` finding's
 * card is scrolled to once the diff renders.
 */
function FileDiff({ round, path, items, focus }: { round: number; path: string; items: ItemRecord[]; focus?: string }) {
    const [patch, setPatch] = useState<string>();
    const [error, setError] = useState<string>();
    useEffect(() => {
        let live = true;
        fetchDiff(round, path).then(
            (text) => live && setPatch(text),
            (caught: unknown) => live && setError(caught instanceof Error ? caught.message : 'The diff could not be read')
        );
        return () => {
            live = false;
        };
    }, [round, path]);
    if (error) return <p className="block-note">{error}</p>;
    if (patch === undefined) return <p className="block-note">Reading the diff of {path}…</p>;
    if (!patch.trim()) return <p className="block-note">No line changes: a rename or a binary file.</p>;
    return (
        <CodeViewer
            source={patch}
            format="diff"
            language={resolveLanguage(patch, undefined, path)}
            title={path}
            label={`Diff of ${path}`}
            notes={(row) => {
                const here = findingsOnRow(items, path, row);
                return here.length ? <FindingCards items={here} {...(focus ? { focus } : {})} /> : null;
            }}
        />
    );
}

/** One changed file, its diff fetched once opened, with how many findings sit on it. */
function FileEntry({ round, file, name, items }: { round: number; file: ChangedFile; name: string; items: ItemRecord[] }) {
    const [shown, setShown] = useState(false);
    const count = items.filter((item) => item.anchor?.file === file.path).length;
    return (
        <details className="review-file" onToggle={(event) => setShown(event.currentTarget.open)}>
            <summary>
                <span className="file-path">{name}</span>
                <span className="mono small change-add">+{file.additions}</span>
                <span className="mono small change-remove">−{file.deletions}</span>
                {count > 0 && <span className="count">{count}</span>}
            </summary>
            {shown && <FileDiff round={round} path={file.path} items={items} />}
        </details>
    );
}

/** A folder of changed files, open by default and collapsible, with its subfolders and files indented under it. */
function FolderEntry({
    folder,
    round,
    byPath,
    items
}: {
    folder: Folder;
    round: number;
    byPath: ReadonlyMap<string, ChangedFile>;
    items: ItemRecord[];
}) {
    return (
        <>
            {folder.folders.map((child) => (
                <details key={child.name} className="review-folder" open>
                    <summary>
                        <span className="file-path">{child.name}/</span>
                    </summary>
                    <div className="review-folder-body">
                        <FolderEntry folder={child} round={round} byPath={byPath} items={items} />
                    </div>
                </details>
            ))}
            {folder.files.map(({ name, path }) => (
                <FileEntry key={path} round={round} file={byPath.get(path)!} name={name} items={items} />
            ))}
        </>
    );
}

/** The changed files, folded until opened, as a tree of collapsible folders from their common root, each file's diff opened on demand. */
function Files({ round, items }: { round: RoundRecord; items: ItemRecord[] }) {
    const paths = round.files.map((file) => file.path);
    const root = commonRoot(paths);
    const byPath = new Map(round.files.map((file) => [file.path, file]));
    return (
        <details className="review-files" aria-label="The diff">
            <summary>
                <h2 className="eyebrow">The diff, with the findings beside their lines</h2>
            </summary>
            {root.length > 0 && <div className="mono small muted">{root.join('/')}/</div>}
            <FolderEntry folder={buildTree(paths, root)} round={round.n} byPath={byPath} items={items} />
        </details>
    );
}

/** A chart, matrix or tree the page draws from the findings, framed and captioned like any block. */
function Derived({ id, type, config, caption }: { id: string; type: string; config: Record<string, unknown>; caption: string }) {
    return <BlockView block={{ id, type, config, caption }} placement="history" />;
}

/** The findings as charts, a risk matrix and a file heat map, each shown while its view is on. */
function Views({ round, items }: { round: RoundRecord; items: ItemRecord[] }) {
    const views = useSelector((view) => view.preferences?.views, deepEqual);
    const issues = items.filter((item) => item.kind === 'issue');
    const kinds: ItemKind[] = ['issue', 'opinion', 'question', 'followup'];
    const shownKinds = kinds.filter((kind) => kind !== 'followup' || items.some((item) => item.kind === kind));
    const charts = views?.charts !== false && items.length > 0;
    const matrix = views?.matrix !== false && issues.some((item) => item.likelihood && item.impact);
    return (
        <div className="review-views">
            {charts && (
                <div className="section-row">
                    <Derived
                        id="findings-severity"
                        caption="Issues by severity"
                        type="bar"
                        config={barConfig.parse({
                            series: ['Issues'],
                            data: SEVERITIES.map((severity) => [
                                severity[0]!.toUpperCase() + severity.slice(1),
                                issues.filter((item) => item.severity === severity).length
                            ])
                        })}
                    />
                    <Derived
                        id="findings-kind"
                        caption="Findings by kind"
                        type="bar"
                        config={barConfig.parse({
                            series: ['Findings'],
                            data: shownKinds.map((kind) => [KIND_NAMES[kind], items.filter((item) => item.kind === kind).length])
                        })}
                    />
                </div>
            )}
            {matrix && (
                <Derived
                    id="findings-risk"
                    caption="The issues by likelihood and impact"
                    type="riskMatrix"
                    config={riskMatrixConfig.parse({
                        items: issues
                            .filter((item) => item.likelihood && item.impact)
                            .slice(0, 20)
                            .map((item) => ({
                                label: `${item.id} ${plainTitle(item.title)}`,
                                likelihood: item.likelihood,
                                impact: item.impact
                            }))
                    })}
                />
            )}
            {views?.heatmap !== false && round.files.length > 0 && (
                <Derived
                    id="findings-files"
                    caption="Findings by changed file"
                    type="fileTree"
                    config={fileTreeConfig.parse({
                        files: round.files.slice(0, 200).map((file) => {
                            const count = items.filter((item) => item.anchor?.file === file.path).length;
                            return { path: file.path, change: file.status, ...(count ? { note: plural(count, 'finding') } : {}) };
                        })
                    })}
                />
            )}
        </div>
    );
}

/** The rail: every finding by its title, oldest first, marked once reacted to. */
function FindingList({ round }: { round: RoundRecord }) {
    const entries = useSelector(
        (view) =>
            roundItems(view, round.n)
                .map((item) => ({
                    key: item.id,
                    createdAt: itemCreated(item),
                    title: item.title,
                    anchor: item.anchor,
                    reacted: view.reactions[item.id]?.verdict
                }))
                .sort(byCreation),
        deepEqual
    );
    const { goTo } = useActions();
    if (!findingsUnlocked(round))
        return (
            <nav className="rail" aria-label="Findings">
                <div className="nav-heading">FINDINGS</div>
                <p className="small muted">They show once you finish or skip the walkthrough.</p>
            </nav>
        );
    return (
        <nav className="rail" aria-label="Findings">
            <div className="nav-heading">
                FINDINGS{' '}
                <span className="mono">
                    {entries.filter((entry) => entry.reacted).length}/{entries.length}
                </span>
            </div>
            <ol className="contents">
                {entries.map((entry, index) => (
                    <li key={entry.key}>
                        <button type="button" className="nav-item" onClick={() => goTo(`item:${entry.key}`)}>
                            <span className="mono muted contents-number">{index + 1}</span>
                            <RailEntryText anchor={entry.anchor} title={entry.title} />
                            {entry.reacted && (
                                <span className="state-mark state-answered" role="img" aria-label={`you chose ${entry.reacted}`}>
                                    <CheckIcon size={9} />
                                </span>
                            )}
                        </button>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

/** Before the walkthrough is done: nothing of the findings, and the ways to get to them. */
function Locked({ round }: { round: RoundRecord }) {
    const { setTab, send } = useActions();
    const current = useIsCurrentRound(round);
    const readOnly = useReadOnly();
    const [busy, track] = useBusy();
    return (
        <div className="locked">
            <LockIcon size={18} />
            <h1>The findings come after the walkthrough</h1>
            <p className="lede">
                Read the change and give your own take first, so you judge the agent's findings rather than nod along. They unlock
                when you finish the walkthrough, or skip to them.
            </p>
            <div className="row">
                <button type="button" className="button-secondary" onClick={() => setTab('walkthrough')}>
                    Back to the walkthrough
                </button>
                {current && !readOnly && round.publishedAt && (
                    <button
                        type="button"
                        className="button-link"
                        disabled={busy}
                        onClick={() => quietly(track(send({ type: 'walkthrough.done', how: 'skipped' })))}
                    >
                        Skip to findings
                    </button>
                )}
            </div>
        </div>
    );
}

/**
 * The Review tab: locked until the walkthrough is finished or skipped, then every verified finding with its reaction,
 * and the views the reviewer keeps on: charts, the risk matrix, the file heat map and the diff with cards beside lines.
 */
export function Findings() {
    const round = useShownRound();
    const items = useSelector((view) => roundItems(view, round.n), deepEqual);
    const reacted = useSelector((view) => items.filter((item) => view.reactions[item.id]).length);
    const diff = useSelector((view) => view.preferences?.views.diff !== false);
    const unlocked = findingsUnlocked(round);
    return (
        <>
            <Rail>
                <FindingList round={round} />
            </Rail>
            <main className="main" id="main">
                <div className="main-inner">
                    {!unlocked ? (
                        <Locked round={round} />
                    ) : (
                        <>
                            <header className="page-head">
                                <div className="eyebrow">
                                    Review · round {round.n}
                                    <span className="mono">
                                        {' '}
                                        · {reacted} of {plural(items.length, 'finding')} reacted to
                                    </span>
                                </div>
                                <h1>What the review found</h1>
                                <p className="lede">
                                    Each finding survived a pass that tried to refute it. Agree, reword or reject each one, or ask
                                    the agent about it first: only what you agree with or reword becomes a comment.
                                </p>
                            </header>
                            {items.length === 0 ? (
                                noAiReview(round.reviewers) ? (
                                    <p className="muted">
                                        No AI review was run for this round: you chose none when you started it. Your own comments
                                        are in the Comments tab.
                                    </p>
                                ) : round.progress?.reviewedAt ? (
                                    <p className="muted">
                                        The review is done and found nothing to raise. The diff is below if you want to look
                                        yourself.
                                    </p>
                                ) : (
                                    <p className="muted">
                                        The agent's review is still running. Findings appear here as it verifies them.
                                    </p>
                                )
                            ) : (
                                <>
                                    <Views round={round} items={items} />
                                    {items.map((item) => (
                                        <Finding key={item.id} id={item.id} fold />
                                    ))}
                                </>
                            )}
                            {diff && <Files round={round} items={items} />}
                        </>
                    )}
                </div>
            </main>
        </>
    );
}
