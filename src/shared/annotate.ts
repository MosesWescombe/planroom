import { z } from 'zod';
import { recordId } from './blocks.js';
import { type LineIndex, lineIndex } from './readthrough.js';
import {
    byPosition,
    type ChangedFile,
    type CodeAnchor,
    changedFile,
    codeAnchor,
    currentRound,
    DENSITIES,
    HOSTS,
    MAX_QUOTED_LINES,
    type NoteRecord,
    placeComment,
    postRecord,
    type ReviewRecord,
    reviewTarget
} from './review.js';

/**
 * An annotation's records and the pure derivations over them. The author of a PR runs it: the agent drafts short
 * comments saying why changes exist, the author keeps, rewords or drops each, and Post sends what was kept. The agent
 * writes only `annotations`; the page writes only `annotationMarks` and the author's own `notes`, so neither side
 * overwrites the other, as with Review's items and reactions. The page and the server both run these derivations, so
 * the comments Post sends are the ones the page drew.
 */

// ---------------------------------------------------------------- scope and density

/** How far down the not-obvious list the agent goes: light, normal or heavy. */
export const density = z.enum(DENSITIES);
export type Density = z.infer<typeof density>;

export const DENSITY_TITLES: Record<Density, string> = {
    light: 'Light',
    normal: 'Normal',
    heavy: 'Heavy'
};

export const DENSITY_DETAILS: Record<Density, string> = {
    light: 'Only reasons a reviewer would very likely ask about',
    normal: 'Also reasons a reviewer might ask about',
    heavy: 'Also anything a newcomer to the code might not get'
};

/** The author's annotate preferences, kept per machine beside Review's: the density the next annotation starts at. */
export const annotatePreferences = z.object({ density: density.default('normal') });
export type AnnotatePreferences = z.infer<typeof annotatePreferences>;

/** What the ticket asks for, which decides what is out of scope. The agent finds it; the author can correct it. */
export const scopeContent = z.object({
    /** The ticket's key, e.g. `PLAT-412`; none when the agent found no ticket and the card asks the author. */
    ticket: z.string().trim().min(1).max(60).optional(),
    link: z.string().trim().url().max(1000).optional(),
    /** The ticket's own title. */
    title: z.string().trim().min(1).max(300).optional(),
    /** What is in scope, one short line each. */
    bullets: z.array(z.string().trim().min(1).max(400)).max(20)
});
export type ScopeContent = z.infer<typeof scopeContent>;

/** The scope as stored: the agent's, or the author's correction of it, with when they made it. */
export const scopeRecord = scopeContent.extend({ editedAt: z.string().optional() });
export type ScopeRecord = z.infer<typeof scopeRecord>;

// ---------------------------------------------------------------- snapshots

/**
 * One snapshot of the author's working copy: a commit built from it without touching the branch, the index or any file,
 * and the diff from the merge base to it. The first is taken when the annotation starts; the agent asks for another
 * after each rework.
 */
export const snapshotRecord = z.object({
    n: z.number().int().min(1),
    commit: z.string(),
    base: z.string(),
    files: z.array(changedFile),
    index: lineIndex.optional(),
    /** Why the agent took it, e.g. "split the retry loop". */
    reason: z.string(),
    at: z.string()
});
export type SnapshotRecord = z.infer<typeof snapshotRecord>;

// ---------------------------------------------------------------- the annotation

/** Where the PR's head stands against the last snapshot: it has the same code, has not got it yet, or moved on. */
export const HEAD_STATES = ['same', 'behind', 'moved'] as const;

/** An annotation: the PR or branch it is of, the scope, the density, its snapshots and what Post sent. */
export const annotateRecord = z.object({
    target: reviewTarget,
    title: z.string(),
    description: z.string().default(''),
    author: z.string().optional(),
    link: z.string().optional(),
    source: z.string().optional(),
    destination: z.string().optional(),
    /**
     * Set when the PR's branch is not checked out here: why the agent cannot rework the code. The comments are on the
     * branch's last commit, and pushback and rework are off.
     */
    reworkOff: z.string().optional(),
    /** The branch the author switched the annotation from to its pull request. */
    switched: z.object({ branch: z.string(), at: z.string() }).optional(),
    scope: scopeRecord.optional(),
    density: density.default('normal'),
    snapshots: z.array(snapshotRecord).min(1),
    /** The PR's head against the last snapshot, as last checked, and the head it moved to. */
    head: z.object({ state: z.enum(HEAD_STATES), commit: z.string().optional(), at: z.string() }).optional(),
    /** When the author last asked the agent to commit and push. */
    pushRequestedAt: z.string().optional(),
    posting: z
        .object({
            state: z.enum(['posting', 'partial', 'moved', 'behind', 'error']),
            at: z.string(),
            error: z.string().optional(),
            moved: z.object({ head: z.string(), keys: z.array(z.string()) }).optional()
        })
        .optional(),
    posts: z.record(z.string(), postRecord).default({}),
    postedAt: z.string().optional()
});
export type AnnotateRecord = z.infer<typeof annotateRecord>;

/** The last snapshot: the code the page shows and Post places comments on. */
export function currentSnapshot(annotate: Pick<AnnotateRecord, 'snapshots'>): SnapshotRecord {
    return annotate.snapshots[annotate.snapshots.length - 1]!;
}

// ---------------------------------------------------------------- the agent's annotations

/**
 * What an annotation says. `why` gives the reason for a change that is not obvious, `moved` marks code that moved,
 * `outOfScope` justifies a change the ticket does not ask for. A `suggestion` is the agent's opinion on lines with no
 * comment, and is never posted.
 */
export const ANNOTATION_KINDS = ['why', 'moved', 'outOfScope', 'suggestion'] as const;
export const annotationKind = z.enum(ANNOTATION_KINDS);
export type AnnotationKind = z.infer<typeof annotationKind>;

export const ANNOTATION_KIND_TITLES: Record<AnnotationKind, string> = {
    why: 'Why',
    moved: 'Moved',
    outOfScope: 'Out of scope',
    suggestion: 'Suggestion'
};

/** The short bold tag a comment opens with, by kind: a reviewer scans for these. */
export const ANNOTATION_TAGS: Partial<Record<AnnotationKind, string>> = {
    moved: '**Moved:**',
    outOfScope: '**Out of scope:**'
};

/** The longest comment the agent drafts: one or two sentences. */
export const MAX_ANNOTATION_TEXT = 600;

/** One annotation as the agent sends it. */
export const annotationContent = z
    .object({
        id: recordId,
        kind: annotationKind,
        /** The changed lines it sits on, on the new side, or the old side for removed code. */
        anchor: codeAnchor,
        /** The comment, one or two sentences of why with no tag; a suggestion's own words. */
        text: z.string().trim().min(1).max(MAX_ANNOTATION_TEXT),
        /** Where moved code came from. */
        from: codeAnchor.optional(),
        /** The agent's own view on the change, kept on the card and never posted. */
        opinion: z.string().trim().min(1).max(2000).optional()
    })
    .superRefine((annotation, ctx) => {
        if (annotation.anchor.start === undefined && annotation.kind !== 'suggestion')
            ctx.addIssue({ code: 'custom', path: ['anchor', 'start'], message: 'a comment names its lines' });
        if (annotation.kind === 'suggestion' && annotation.opinion !== undefined)
            ctx.addIssue({ code: 'custom', path: ['opinion'], message: 'a suggestion is an opinion: put it in `text`' });
    });
export type AnnotationContent = z.infer<typeof annotationContent>;

/** How a rework left a comment's lines: changed under it, or gone, so it sits on the file. */
export const ANNOTATION_FLAGS = ['changed', 'orphaned'] as const;

/** A stored annotation: its content, version and snapshot, the code it sits on, and how a rework left it. */
export const annotationRecord = z.object({
    id: recordId,
    kind: annotationKind,
    anchor: codeAnchor,
    text: z.string(),
    from: codeAnchor.optional(),
    opinion: z.string().optional(),
    version: z.number().int().min(1),
    /** The snapshot its anchor is on. */
    snapshot: z.number().int().min(1),
    code: z.array(z.string()).max(MAX_QUOTED_LINES).optional(),
    flag: z.enum(ANNOTATION_FLAGS).optional(),
    /** Why the agent withdrew it, if it did. */
    withdrawn: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string()
});
export type AnnotationRecord = z.infer<typeof annotationRecord>;

// ---------------------------------------------------------------- the author's marks

/**
 * The author's choice on one annotation: dropped (greyed, never posted, can come back) or reworded with their own text.
 * With neither, the comment is kept as drafted.
 */
export const annotationMark = z.object({
    dropped: z.boolean().optional(),
    text: z.string().trim().min(1).max(8000).optional(),
    /** The annotation's version when the author reworded it: a later version is a new draft offered beside theirs. */
    version: z.number().int().min(1),
    at: z.string()
});
export type AnnotationMark = z.infer<typeof annotationMark>;

/** The annotation fields of the session state and the page view. */
export interface AnnotateParts {
    annotate: AnnotateRecord | null;
    annotations: Record<string, AnnotationRecord>;
    annotationMarks: Record<string, AnnotationMark>;
    notes: Record<string, NoteRecord>;
}

/** An annotation's live record, or undefined when it is withdrawn or missing. */
export function liveAnnotation(parts: Pick<AnnotateParts, 'annotations'>, id: string): AnnotationRecord | undefined {
    const record = Object.hasOwn(parts.annotations, id) ? parts.annotations[id] : undefined;
    return record && !record.withdrawn ? record : undefined;
}

/** A comment's text with its kind's tag in front. */
export function taggedText(kind: AnnotationKind, text: string): string {
    const tag = ANNOTATION_TAGS[kind];
    return tag ? `${tag} ${text}` : text;
}

// ---------------------------------------------------------------- derived comments

/** One comment as the page shows it and Post sends it. */
export interface AnnotateComment {
    /** `annotation:<id>` or `note:<id>`. */
    key: string;
    source: 'annotation' | 'note';
    /** For an agent's comment: its kind and id. */
    kind?: Exclude<AnnotationKind, 'suggestion'>;
    annotationId?: string;
    anchor?: CodeAnchor;
    /** Where Post puts it: its anchor as the host takes it. */
    placed?: CodeAnchor;
    /** The words the author edits: the agent's text, their reword, or their own comment. */
    text: string;
    /** The text with its tag. */
    content: string;
    /** The body Post sends. */
    body: string;
    dropped: boolean;
    reworded: boolean;
    /** The agent's newer draft, offered beside the author's reword after a rework. */
    offered?: string;
    /** How a rework left its lines. */
    flag?: (typeof ANNOTATION_FLAGS)[number];
    opinion?: string;
    code?: string[];
    createdAt: string;
}

/**
 * Every comment of the annotation in post order: the agent's live, non-suggestion annotations with the author's marks,
 * then the author's own notes, by file and line. Dropped comments are listed with `dropped` set so the page can grey
 * them; Post leaves them out. Placed by Review's rules for the annotation's host, with no sign-off.
 */
export function annotateComments(parts: AnnotateParts): AnnotateComment[] {
    const annotate = parts.annotate;
    if (!annotate) return [];
    const snapshot = currentSnapshot(annotate);
    const anyLine = annotate.target.kind === 'pr' ? HOSTS[annotate.target.host].anyLine : false;
    const place = (anchor: CodeAnchor | undefined, code: string[] | undefined, content: string) =>
        placeComment(snapshot.index, anchor, code, content, { signed: false, anyLine });
    const comments: AnnotateComment[] = [];
    for (const annotation of Object.values(parts.annotations)) {
        if (annotation.withdrawn || annotation.kind === 'suggestion') continue;
        const mark = parts.annotationMarks[annotation.id];
        const text = mark?.text ?? annotation.text;
        const content = taggedText(annotation.kind, text);
        comments.push({
            key: `annotation:${annotation.id}`,
            source: 'annotation',
            kind: annotation.kind,
            annotationId: annotation.id,
            anchor: annotation.anchor,
            ...place(annotation.anchor, annotation.code, content),
            text,
            content,
            dropped: Boolean(mark?.dropped),
            reworded: mark?.text !== undefined,
            ...(mark?.text !== undefined && annotation.version > mark.version && annotation.text !== mark.text
                ? { offered: annotation.text }
                : {}),
            ...(annotation.flag ? { flag: annotation.flag } : {}),
            ...(annotation.opinion ? { opinion: annotation.opinion } : {}),
            ...(annotation.code ? { code: annotation.code } : {}),
            createdAt: annotation.createdAt
        });
    }
    for (const note of Object.values(parts.notes)) {
        comments.push({
            key: `note:${note.id}`,
            source: 'note',
            ...(note.anchor ? { anchor: note.anchor } : {}),
            ...place(note.anchor, note.code, note.text),
            text: note.text,
            content: note.text,
            dropped: false,
            reworded: false,
            ...(note.code ? { code: note.code } : {}),
            createdAt: note.createdAt ?? note.at
        });
    }
    return comments.sort(byPosition);
}

/** The comments Post sends: every comment the author kept, and their own. Opinions and suggestions are never in it. */
export function postableComments(parts: AnnotateParts): AnnotateComment[] {
    return annotateComments(parts).filter((comment) => !comment.dropped);
}

/** The agent's suggestions: opinions on lines with no comment, listed apart and never posted. */
export function suggestions(parts: Pick<AnnotateParts, 'annotations'>): AnnotationRecord[] {
    return Object.values(parts.annotations)
        .filter((annotation) => annotation.kind === 'suggestion' && !annotation.withdrawn)
        .sort((a, b) => byPosition({ key: a.id, anchor: a.anchor }, { key: b.id, anchor: b.anchor }));
}

/** The side list's order: out of scope first, then moved, then why, then the author's own; dropped ones last. */
const SIDE_ORDER: Record<string, number> = { outOfScope: 0, moved: 1, why: 2, note: 3 };

/** The comments in the side list's order, each group by file and line. */
export function sideList(comments: readonly AnnotateComment[]): AnnotateComment[] {
    const rank = (comment: AnnotateComment) => (comment.dropped ? 10 : (SIDE_ORDER[comment.kind ?? 'note'] ?? 9));
    return [...comments].sort((a, b) => rank(a) - rank(b) || byPosition(a, b));
}

/** How many comments of each kind are kept, for the side list's counts. */
export function countByKind(
    comments: readonly AnnotateComment[]
): Record<'outOfScope' | 'moved' | 'why' | 'note' | 'dropped', number> {
    const counts = { outOfScope: 0, moved: 0, why: 0, note: 0, dropped: 0 };
    for (const comment of comments) counts[comment.dropped ? 'dropped' : (comment.kind ?? 'note')] += 1;
    return counts;
}

/** The changed files with no comment on them, listed by name so the author can push back on a whole file. */
export function uncommentedFiles(parts: AnnotateParts): ChangedFile[] {
    const annotate = parts.annotate;
    if (!annotate) return [];
    const commented = new Set(
        [...annotateComments(parts), ...suggestions(parts)].flatMap((comment) => (comment.anchor ? [comment.anchor.file] : []))
    );
    return currentSnapshot(annotate).files.filter((file) => !commented.has(file.path));
}

/** The comments as Markdown, for a branch with no PR yet: each under its file and lines, in post order. */
export function annotateMarkdown(title: string, comments: readonly AnnotateComment[]): string {
    const sections = comments
        .filter((comment) => !comment.dropped)
        .map((comment) => {
            const anchor = comment.placed ?? comment.anchor;
            const where = anchor
                ? `\`${anchor.file}${anchor.start === undefined ? '' : `:${anchor.start}${anchor.end && anchor.end !== anchor.start ? `-${anchor.end}` : ''}`}\``
                : 'The PR';
            return `### ${where}\n\n${comment.content}`;
        });
    return `# Comments on ${title}\n\n${sections.join('\n\n')}\n`;
}

/** Whether Post already sent the annotation's comments, which makes the session read-only. */
export function annotatePosted(annotate: Pick<AnnotateRecord, 'postedAt'> | null): boolean {
    return Boolean(annotate?.postedAt);
}

// ---------------------------------------------------------------- the diff the page reads

/** The ends of one diff the page reads code from: a review's round, or an annotation's snapshot. */
export interface DiffEnds {
    n: number;
    base: string;
    head: string;
    files: ChangedFile[];
    index?: LineIndex;
}

/** The diff `n` names, or the current one: a review's round, or an annotation's snapshot. Undefined when there is none. */
export function diffEndsOf(
    state: { review: ReviewRecord | null; annotate: AnnotateRecord | null },
    n: number | undefined
): DiffEnds | undefined {
    if (state.review) {
        const round = n === undefined ? currentRound(state.review) : state.review.rounds.find((candidate) => candidate.n === n);
        return (
            round && {
                n: round.n,
                base: round.base,
                head: round.head,
                files: round.files,
                ...(round.index ? { index: round.index } : {})
            }
        );
    }
    if (state.annotate) {
        const snapshot =
            n === undefined ? currentSnapshot(state.annotate) : state.annotate.snapshots.find((candidate) => candidate.n === n);
        return (
            snapshot && {
                n: snapshot.n,
                base: snapshot.base,
                head: snapshot.commit,
                files: snapshot.files,
                ...(snapshot.index ? { index: snapshot.index } : {})
            }
        );
    }
    return undefined;
}
