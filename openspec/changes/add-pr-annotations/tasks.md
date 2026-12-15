# Tasks

## 1. Lift shared code out of Review

- [x] 1.1 Turn the placement half of `deriveComments` (`placement`, `looseOpening`, `commentBody` without a sign-off) in `src/shared/review.ts` into a function over an anchor and a text, called by Review; verify the existing `src/shared/review.test.ts` passes unchanged
- [x] 1.2 Turn `postRound` in `src/server/posting.ts` into a posting loop over `DerivedComment[]`, a `posts` record and the diff's two ends, with the head check passed in as a strategy; add Review's commit-comparing strategy and verify `src/server/review.test.ts`, `bitbucket.test.ts` and `azure.test.ts` pass unchanged
- [x] 1.3 Add a small interface for the current diff's ends and make the `api/review/diff`, `search` and `folder` routes in `src/server/http.ts` read through it, with Review implementing it; verify `src/server/http.test.ts` passes unchanged
- [x] 1.4 Add a test beside each lifted function that pins Review's bodies, placement, posting order and head check, so a later change to the shared code fails it; verify the tests pass on Review

## 2. The annotate kind, records and events

- [x] 2.1 Add `annotate` to `sessionKind` in `src/shared/state.ts`, with `SERVER_NAMES.annotate = 'planroom-annotate'`, and add the fifth kind to every `Record<SessionKind, ...>` map; verify `pnpm typecheck` shows no missing entry
- [x] 2.2 Add `src/shared/annotate.ts` with JSDoc: `state.annotate`, `state.annotations` and `state.annotationMarks` with the fields in design D2, and the `planroom_annotate` input in `src/shared/tools.ts`; verify `src/shared/annotate.test.ts` covers each record, a suggestion with no comment and an old session loading unchanged
- [x] 2.3 Add the agent events `scope.set`, `annotation.upsert`, `annotation.withdraw`, `snapshot.take` and `comment.reply`, and the page events `scope.edit`, `annotation.mark`, `pushback`, `density.set`, `push.request`, `annotations.post` and the branch-to-PR switch, in `src/shared/events.ts`; verify `events.test.ts` shows each accepted in annotate and refused in the other kinds, and review events refused in annotate
- [x] 2.4 Apply the events in `src/server/agentApply.ts` and `pageApply.ts`, so the agent writes only annotations and the page writes only marks; verify tests show a mark surviving a re-draft and a withdrawn annotation keeping its drop
- [x] 2.5 Return the line index's existing `moves` (`findMoves` in `src/server/lineIndex.ts` already finds blocks of 3 or more distinct lines that moved between hunks) to the agent as move hints, from `planroom_annotate` and after each snapshot; verify a test shows a moved block hinted and a two-line block not hinted

## 3. Opening and resuming

- [x] 3.1 Add the `--annotate` flag in `src/cli.ts` and the annotate server and `planroom_annotate({ target, local?, newPage? })` in `src/server/mcp.ts`, resolving the target with `resolveTarget`; verify `mcp.test.ts` shows `planroom_annotate` and the shared tools and no plan-only tools
- [x] 3.2 Open and resume sessions under `.planroom/annotations/<id>/` in `src/server/session.ts`, with a PR link, a number, a branch with an open PR and a branch with none, and read-only after Post; verify tests cover each target, resume with marks restored and the page taken over by another target
- [x] 3.3 Add the branch-to-PR switch, as Review's `review.retarget` does; verify a test shows comments kept across the switch

## 4. Snapshots

- [x] 4.1 Add the snapshot builder to `src/server/worktree.ts`: a temporary `GIT_INDEX_FILE`, `read-tree HEAD`, `add -A`, `write-tree` and `commit-tree -p HEAD` with the fixed identity, deleting the temporary index in `finally`; verify `worktree.test.ts` shows the branch commit, the real index and every file unchanged, a new file included, an ignored file excluded and a deleted file removed
- [x] 4.2 Keep each snapshot with a ref under `refs/planroom/annotate/<id>/` and delete the refs when the session ends; verify a test shows the commit surviving `git gc` and no ref left after the end
- [x] 4.3 Apply `snapshot.take`: skip an empty diff, rebuild `files` and `index` with `changedFiles` and `buildLineIndex(base, snapshot)`, move each comment through the diff's hunks with `diffHunks` and `mapSpan`, flag it and return the moved, flagged and orphaned lists; verify tests cover shifted lines, changed lines, removed lines, new lines and a kept comment keeping its words
- [x] 4.4 Take the first snapshot when the annotation starts, so uncommitted edits are annotated, and make the session read-only when the PR's branch is not checked out; verify tests cover both

## 5. Posting

- [x] 5.1 Add annotate's head-check strategy, which compares the snapshot's tree with the PR head's tree, and call the shared posting loop with the kept comments and the author's notes only; verify tests cover a same-code different-commit head matching, a differing head blocking Post with "Not pushed yet", and a moved head offering re-anchor, drop or post anyway
- [x] 5.2 Post comments live and resolved with no summary and no tasks, a published comment on Bitbucket and a thread on Azure DevOps, each resolved once created; verify tests with injected host fakes cover both hosts, a dropped comment and an opinion not sent, and the byte-for-byte body
- [x] 5.3 Add retry safety, recording each host id as soon as the comment is created; verify a test shows "posted 6 of 7" and a retry sending one comment
- [x] 5.4 Add Copy as Markdown for a branch with no PR, with no network call, and Commit and push as a request to the agent (`push.request`); verify tests cover the copy and that the agent commits and pushes only after the request

## 6. The page

- [x] 6.1 Add `src/ui/annotate/` with the scope card (edit sends `scope.edit`), the density setting that remembers the last choice, and the "Not pushed yet" note; verify `annotate.test.tsx` (jsdom) covers a ticket scope, a scope with no ticket asking the author, a scope edit and the density start at normal
- [x] 6.2 Add comment cards on `BitbucketComment` with its `DiffContext` excerpt, widening to the whole hunk, with `CommentEditor` for rewording in place, and no sign-off or percent-yours meter; verify tests cover only commented changes shown, a widened card and a reword
- [x] 6.3 Add Drop in one click and one key, the greyed dropped group with restore, the side list with out of scope first, and the author's own comments on selected lines; verify tests cover drop, restore, the key, side list order and an own comment posted as written
- [x] 6.4 Add the folded opinion section with its Rework button, the cards for suggestions with no comment, files with no comment listed by name and the pushback controls on cards, lines, files and the PR thread; verify tests cover each pushback reaching the agent and an opinion never in the post list
- [x] 6.5 Add the code changed flag and the new diff after a snapshot; verify a test shows comments moving and a changed one flagged
- [x] 6.6 Wire the annotate page into `src/ui/components/Shell.tsx`, `TopBar.tsx` and `EndSession.tsx`; verify the page opens for the annotate kind and the other kinds are unchanged

## 7. Skill and install

- [x] 7.1 Write `skills/planroom-annotate/SKILL.md`: the author runs it, how to find the ticket and set the scope, the three rules and density, one or two sentences of why with the tags and no sign-off, opinions kept apart, reworking and signalling with `snapshot.take`, committing and pushing only on request, and suggesting a draft PR or no reviewers yet; verify the skill names each rule and the signal
- [x] 7.2 Register `planroom-annotate` in `src/server/install.ts` with `planroom mcp --annotate`, link its skill, and remove both on uninstall, leaving `~/Planroom/` alone; verify `install.test.ts` covers five servers, the linked skill and uninstall removing both

## 8. Ops and rollout

- [ ] 8.1 Run `pnpm build`, then check an annotation end to end through `claude mcp` and a browser on a scratch PR: a scope card, a drop, a pushback and rework, a snapshot, Commit and push, and Post on Bitbucket and on Azure DevOps
- [ ] 8.2 Run `planroom install` and check the fifth server and skill appear, then `planroom uninstall` and check they go
- [ ] 8.3 Archive `add-pitch-cards` before this change, then update the kind list in `planning-sessions` to name annotate
- [ ] 8.4 Release the new version of the package, with a note that users run `planroom install` again to get `planroom-annotate`

## 9. Tests

- [x] 9.1 Add an end-to-end test in the style of `src/server/planroom.e2e.test.ts`: open an annotation on a temporary repo, set the scope, draft comments, drop one, push back, snapshot, post to an injected host and verify every step passes
- [x] 9.2 Add a test that a snapshot taken while the real index holds staged changes leaves them staged and the branch untouched

## 10. Verify

- [x] 10.1 Run the validation steps in AGENTS.md in order (lint, typecheck, test) and verify all three pass, with Review's tests unchanged
- [x] 10.2 Run `pnpm exec openspec validate add-pr-annotations --strict` and verify it passes
