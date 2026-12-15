# Design

## Context

See proposal.md for why. Planroom has four session kinds (plan, ask, review, pitch). The server picks the kind from a flag and `planroom install` registers one MCP server per kind. Review already does most of what annotate needs: it resolves a PR or branch with `resolveTarget`, builds a diff and line index, re-anchors a comment with `reanchor`, places comments by fixed rules and posts them with a head check in `postRound`. Review keeps the agent's records (`items`) apart from the page's (`reactions`).

Three limits shape the design:

- Every diff helper runs `git diff <base> <head>` on commits. Nothing reads unsaved files or new untracked files.
- `worktree.ts` already makes commits without touching a branch, with a fixed identity, for round merges.
- The only file watcher watches a plan's own folder, not the repo.

The write-up's Decisions table (Q-1 to Q-17) fixes the behaviour. This document fixes how it is built. Node >=24, pnpm, and the AGENTS.md rules apply: no em dashes, JSDoc on methods and classes, colocated Vitest tests and Biome.

## Goals / Non-Goals

**Goals:**
- Add a fifth kind that follows the existing pattern for a new kind, so it needs no new architecture.
- Share Review's placement, posting and diff code rather than copy it, with Review's behaviour and tests unchanged.
- Keep comments on their lines while the agent reworks the code, without a commit per rework and without a file watcher.
- Pick established patterns: separate agent and page records, a Strategy for the head check, and a pure function for placement.

**Non-Goals:**
- A second round after review feedback, with earlier annotations carried over (Q-2).
- Bitbucket draft comments, and any check of whether an author can publish them (Q-11).
- Any AI mark or sign-off on a comment (Q-8, Q-13).
- Editing the PR's description, or a summary comment (Q-12).
- Pushing a branch made for an out-of-scope change.
- Offering annotate from the `pr-description` skill, which lives outside this repo.
- Changing Review's behaviour. Review's specs get no delta.

## Decisions

### D1. A fifth kind, `annotate`, with its own server and skill (Q-1)

`sessionKind` gains `annotate`. `SERVER_NAMES.annotate` is `planroom-annotate`, started by `planroom mcp --annotate`, with an entry in `PLANROOMS` in `install.ts` and a skill at `skills/planroom-annotate/SKILL.md`. Records live under `.planroom/annotations/<id>/`. The opener is `planroom_annotate({ target, local?, newPage? })`. Every `Record<SessionKind, ...>` map, and the per-kind messages in `agentApply.ts`, `pageApply.ts`, `mcp.ts`, `Shell.tsx`, `TopBar.tsx` and `EndSession.tsx`, gain the fifth kind. The skill says the PR's author runs it. A reviewer uses Review.

Rejected: a mode of `planroom-review`. The author could not turn annotate off alone, and the two stage flows differ. Rejected: a step in the `pr-description` skill, which lives outside this repo and has no page.

### D2. Agent records apart from page records, as Review's items and reactions (Q-10, Q-14, Q-15)

The pattern is the one Review uses: each side writes only its own records, so neither overwrites the other.

- `state.annotate`: target, title, description, link, source, destination, `scope { ticket?, link?, bullets, editedAt? }`, `density`, `snapshots[] { n, commit, base, files, index, reason, at }`, `posts`, `postedAt`, `posting`.
- `state.annotations` (the agent's): `id`, `kind` (`why`, `moved`, `outOfScope`), `anchor`, `text`, `from?` for a move, `opinion?`, `snapshot`, `flag?` (`changed`, `orphaned`), `withdrawn?`. A suggestion with no comment is `kind: 'suggestion'` and is never posted.
- `state.annotationMarks` (the page's): `keep`, `reword` with `text`, or `drop`, plus the author's own comments as `notes`.

A drop or a reword is a mark, so the agent can re-draft or withdraw an annotation without losing the author's choice. This is also why a kept comment is never overwritten by a scope edit, a density change or a rework.

Rejected: annotate posing as a review, reusing `state.review`, `items` and `reactions` as they are. It would carry stages, takes and a deck that annotate does not have, and every Review change would risk annotate. Rejected: one merged record per comment written by both sides, which makes a rework and a drop race.

### D3. Open with Review's target resolution, and switch a branch to its PR like `review.retarget` (Q-2)

The opener calls `resolveTarget` with the same rules, so a PR link, a number and a branch behave as in Review, and a branch with an open PR becomes `pr-<n>`. A branch with no PR is `branch-<name>`: the comments wait on the page, a page event like `review.retarget` switches to the PR once it is open, and Copy as Markdown is offered until then.

Rejected: an open PR only. It is simplest but cannot run just before `pr-description` opens the draft PR. Rejected: also a second round after review feedback, which is a larger feature of its own (not in this change).

### D4. The agent reads the ticket, the server never does (Q-3, Q-4)

The agent finds the key in the branch, the PR title or the PR description, reads the ticket with its own Jira or Azure DevOps tools and sends `scope.set`. The page shows a scope card and the author edits it with `scope.edit`. An edit goes back to the agent, which adds and withdraws out-of-scope comments but never changes a kept or reworded one. With no ticket, the card asks the author.

Rejected: the PR description's Why as the scope. It is what the author wrote, not what the ticket asks. Rejected: always ask. It makes the author do what the agent can find. Rejected: server-side ticket lookup, because Planroom has no ticket code and credentials would have to live in the server.

### D5. Three rules plus a density setting (Q-5, Q-16)

The rules decide what qualifies: not obvious, moved, out of scope. Moved and out of scope always get a comment. Density (light, normal, heavy, start at normal) decides how far down the not-obvious list the agent goes. The page keeps the last choice in the machine's preferences file, where Review keeps its preferences. `density.set` asks the agent to add or withdraw not-obvious comments. Marks are never changed by it.

Rejected: the rules alone. They are predictable but a large PR still gets many comments, and the author asked for an easy way to have fewer. Rejected: a hard cap per PR, which drops a comment by rank and not by need.

### D6. Short tagged text, no sign-off, no AI mark (Q-6, Q-7, Q-8, Q-13)

A comment is one or two sentences of why. Moved and out-of-scope comments open with a bold tag. There is no "- Claude", no percent-yours meter and no emoji. This sets the user's global marking rule aside for annotations only, by the user's own answer on Q-13: the author approves every comment before it is posted.

Rejected: Review's sign-off rule. Rejected: a robot emoji, or marking only comments the author did not reword. Both keep the global rule, and the author chose against them. Rejected: no tags, because out-of-scope notes become hard to scan for.

### D7. Drop in one click or key, and the opinion folded on the card (Q-10, Q-14, Q-15)

Drop is a mark, so a dropped comment stays on the page greyed in its own group and can be restored. An opinion is a field on the annotation, shown in a folded section with a Rework button. An opinion about lines with no comment is a `suggestion` annotation with a card of its own. Neither kind is posted: Post builds its list from kept comments and the author's notes only.

Rejected: deleting a dropped comment, which cannot be undone. Rejected: opinions as ordinary comments, which would risk posting them.

### D8. Agent signals, the server snapshots the working copy (Q-9, Q-17)

After a rework the agent emits `snapshot.take { reason }`. The server builds a commit from the working copy without touching the branch, the index or any file:

1. `GIT_INDEX_FILE=<tmp> git read-tree HEAD`.
2. `git add -A` with that same temporary index, which honours `.gitignore`.
3. `git write-tree`.
4. `git commit-tree <tree> -p HEAD`, with the fixed identity `worktree.ts` already uses for round merge commits.

This is a throwaway index and `commit-tree`: the real index and branch are never written. A ref under `refs/planroom/annotate/<id>/` keeps each snapshot from garbage collection, and ending the session deletes the refs. An empty diff since the last snapshot makes no new snapshot. The first snapshot is taken when the annotation starts, so uncommitted edits are annotated. The server then rebuilds `files` and `index` with `changedFiles` and `buildLineIndex(base, snapshot)`. Every existing diff helper works on the snapshot unchanged because it is a commit.

Rejected: a commit per rework. It is simple but leaves commits to squash and changes the branch. Rejected: a watcher on the working copy, which needs a repo-wide watcher and flickers while the agent is mid-edit. Rejected: rework after, then annotate again, which has no live loop.

### D9. Comments follow their lines through the diff's hunks (Q-9, Q-17)

For each comment the server reads the hunks of `git diff -U0 <previous> <snapshot>` for its file (`diffHunks`) and maps its lines through them (`mapSpan`). A line before or after a hunk shifts by the lines the hunks above it added or removed. The server flags a comment as `changed` when a hunk rewrote any of its lines or inserted lines inside its span, and as `orphaned`, on the whole file, when every one of its lines was deleted or its file is gone. A comment on the old side stays where it is, flagged `changed` when the base moved. The emit result lists the moved, flagged and orphaned comments, so the agent re-drafts in its next batch. A flagged draft the author has not touched is re-drafted or withdrawn. A kept or reworded comment keeps the author's words.

Rejected: leaving comments at their old line numbers, which lands them on the wrong code. Rejected: re-drafting every comment after every rework, which overwrites the author's words. Rejected: Review's `reanchor`, which finds a comment's first line by its text. It cannot tell a rewritten line from an untouched one, and lands on the wrong copy of a repeated line.

### D10. The head check is a Strategy shared by Review and annotate (Q-17)

`postRound` becomes a posting loop over `DerivedComment[]`, a `posts` record and the diff's two ends. How it knows the code has not moved is a strategy passed in. Review's strategy compares commits. Annotate's compares the snapshot's tree with the PR head's tree, so the same code pushed as a different commit still matches. A moved head falls back to Review's re-anchor, drop or post anyway choice. Review's own behaviour and tests stay as they are.

Rejected: copying `postRound` for annotate. It doubles every later fix. Rejected: comparing commits for annotate, because a snapshot is never a commit on the PR and would never match.

### D11. Placement is a pure function over an anchor and a text (Q-12)

The placement half of `deriveComments` (`placement`, `looseOpening`, `commentBody` without a sign-off) becomes a function over an anchor and a text, called by Review for its comments and by annotate for its own. The rules stay Review's: a Bitbucket range goes on its last line and opens with "Lines 12-18", and a line the diff hides becomes a comment on the file. The posted body equals the previewed body.

Rejected: a second implementation in annotate, which could drift from Review's and break the byte-for-byte rule.

### D12. Post comments live and resolved, with no summary and no tasks (Q-11, Q-12)

Each comment is created live: on Bitbucket as a published comment, not `pending`, and on Azure DevOps as a thread. The author asked after the build for every comment to post resolved, so reviewers read it as a note and not as an open question. The shared posting loop takes a `resolve` option that annotate sets and Review does not: it calls the host's `resolveComment` the moment a comment is created, which on Azure DevOps sets the thread to `fixed`. There is no summary or overview comment and no task. Each comment's host id is recorded as soon as it is created, and `resolved` once it is resolved, so a retry sends only what failed and only resolves a comment created but not resolved. Bitbucket answers 409 for a comment resolved already, which counts as resolved.

Rejected: creating the Azure DevOps thread as `fixed` in one call. It saves a request on one host only, and splits resolving between the host clients and the posting loop.

Rejected: Bitbucket drafts. Docs do not say whether a PR's author can publish them, and no API call publishes drafts. Rejected: an overview comment, or an out-of-scope list in the PR description. Tags already show out-of-scope changes where they are.

### D13. The page shows cards for commented changes only, on Review's comment code (Q-14; thread C-2)

The page lives in `src/ui/annotate/`. Each card reuses `BitbucketComment` with its `DiffContext` excerpt, shows the changed lines it sits on with a few lines either side, and widens to the whole hunk on request. `CommentEditor` rewords a comment in place. Changes with no comment are not shown. Files with no comment are listed by name, so the author can push back on a whole file. The `api/review/diff`, `search` and `folder` routes read the current diff's ends through a small interface that both kinds implement, in place of `state.review` alone.

Rejected: a whole-file diff view of the PR, which the user asked against in comment thread C-2: changes are shown only when relevant to a comment. Rejected: a new card component, which would drift from Review's preview.

### D14. Rework needs the branch checked out, and commit and push are the author's ask (Q-9, Q-17)

The agent edits files in the checkout the session started in. On any other branch the session is read-only from the branch's last commit and says why. Post is blocked until the PR has the last snapshot's code. Commit and push asks the agent to make one commit and push, and the agent does so only then. Pushing back on an out-of-scope change undoes it here. If the author asks, the agent also puts it on a new local branch from the destination branch, never pushed.

Rejected: committing each rework automatically, which is the commit-per-rework option. Rejected: pushing the out-of-scope branch, which makes a PR decision for the author.

### D15. A server hint finds moves, and the agent confirms them (Q-5, Q-7)

`index.moves` finds blocks of 3 or more distinct lines that moved between hunks. It is a hint: the agent confirms each by reading, and finds smaller moves itself.

Rejected: trusting the hint alone, which would tag alike-looking lines as moved. Rejected: no hint, which leaves the agent to spot moves in a large diff by eye.

## Risks / Trade-offs

- [Refactoring Review's comment and posting code breaks Review] -> Lift the shared code first, with Review's existing tests passing before any annotate code is added.
- [A snapshot misses or adds a file, such as an ignored one] -> `git add -A` on a throwaway index honours `.gitignore`. Tests cover new, ignored and deleted files.
- [A crash leaves a temp index or refs behind] -> The temp index is deleted in `finally`, and refs are deleted at session end and listed under one prefix.
- [Moved lines hint is wrong] -> The agent confirms every move by reading.
- [Live comments email each reviewer once per comment] -> The page says so and the skill suggests a draft PR or no reviewers yet.
- [Annotate counts as the author's words with no AI mark] -> The user chose it (Q-13), and the author approves each comment first.
- [`add-pitch-cards` is not archived yet, and also changes `tool-installation` and the session-kind list in `planning-sessions`] -> Archive `add-pitch-cards` first. The `tool-installation` delta here is written on top of it. The kind rule for annotate lives in `annotation-sessions`, so no `planning-sessions` delta is needed to validate. After both archive, update the kind list in `planning-sessions` to name annotate.
- [Pushing `refs/planroom/...` refs to a remote] -> They are local refs and Planroom never pushes them.

## Migration Plan

- Existing sessions load unchanged. `annotate` is added to the allowed kinds and nothing is rewritten.
- Users run `planroom install` again to get the `planroom-annotate` server and skill.
- Rollback: turn off or uninstall `planroom-annotate`. Stored annotations under `.planroom/annotations/` are left in place.

## Open Questions

None outstanding
