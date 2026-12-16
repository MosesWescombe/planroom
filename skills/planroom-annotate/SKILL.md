---
name: planroom-annotate
description: Annotate the user's own pull request or branch on Planroom's live page - a few short comments on changed lines saying why each change exists (always on moved code and on changes outside the ticket's scope), which the author keeps, rewords or drops before they are posted live to Bitbucket Cloud or Azure DevOps, plus pushback on any change that you rework in the code while the page follows along. Use when the author asks to annotate, explain or justify their own PR or branch for its reviewers ("annotate my PR", "add why comments to PR 412", "explain my changes to the reviewers"). Not for reviewing someone else's PR, which is planroom-review.
---

# Planroom Annotate

Planroom Annotate helps the author of a pull request explain it to its reviewers. You draft a few short comments on
changed lines, each saying why that change exists. The author keeps, rewords or drops each one on a live page on
`127.0.0.1`, then posts the kept ones to the PR. The author can also push back on any change, and you rework the code
while the page follows along. It is the `planroom-annotate` MCP server, which `planroom install` registers beside this
skill.

## Who runs it

The PR's author runs it, on their own branch or their own open PR. A reviewer who wants to understand someone else's PR
uses planroom-review instead: offer that and open nothing here.

If the `planroom-annotate` tools are missing, the user turned the server off in `/mcp` or never installed it. Say so
and annotate nothing. If they ask how to get it, `planroom install` (after `npm i -g @moses-wescombe/planroom` if the
command is missing), then reconnecting `planroom-annotate` in `/mcp`, sets it up.

## Start

1. Call `planroom_annotate({ target })`. `target` is a Bitbucket Cloud or Azure DevOps PR link, a PR number of the
   `origin` repo, or a branch name. A branch with an open PR in `origin` annotates that PR. A branch with no PR, or
   `local: true`, annotates the local branch against its merge base with the default branch.
2. Print the returned `url` for the user every time, even when a browser opened. Another annotation takes over the open
   page at the same URL. Pass `newPage: true` only when the user wants it on a separate page.
3. Keep `cursor`: it is your `after` for the first `planroom_wait`.
4. Read what came back:
    - `diff` is the first snapshot of the working copy, uncommitted edits included. The change is
      `git diff <diff.base> <diff.head>`, run in `repoRoot`. `files` lists what changed.
    - `moves` hints at blocks of code that moved, as `from -> to`. A hint is not proof: confirm each move by reading
      both places, and find smaller moves yourself.
    - `pr` has the PR's title, description, author and branches. A local branch has the branch's own.
    - `density` is the author's last choice: `light`, `normal` or `heavy`.
    - `rework` is `{ on: true }` when the branch is checked out in `repoRoot`. `{ off: <reason> }` means you read the
      code at `diff.head` only, edit nothing, and say why when the author pushes back.
5. On `resumed: true`, the annotation already has comments: `annotations` and `notes` show them, with the author's
   drops and rewords. Carry on from there, and redraft nothing the author marked. Call `planroom_state` after a
   compaction too.
6. A running server keeps the code it started with. After a reinstall, ask the user to reconnect `planroom-annotate`
   in `/mcp`, then call `planroom_annotate` again. It resumes from disk under a new URL, so print it.

**Caution:** Do not annotate a PR that already has reviewers without saying so first. Each comment posts live, and
Bitbucket and Azure DevOps email the PR's reviewers once per comment, even though Post resolves it. When the PR has reviewers, suggest the author
makes it a draft PR, or removes the reviewers until the comments are posted.

## Set the scope

Out-of-scope changes always get a comment, so the scope must be right first.

1. Find the ticket key in the branch name, the PR title or the PR description, such as `PLAT-412`.
2. Read the ticket with your own Jira or Azure DevOps tools. Planroom never reads tickets.
3. Send `scope.set` with the `ticket`, its `link`, its `title` and `bullets`: what the ticket asks for, one short line
   each.
4. When you find no ticket, or cannot read it, send `scope.set` with `bullets: []` and no `ticket`. The scope card then
   asks the author.

Once the author edits the scope, `scope.set` is refused: work from their version, and suggest a change in a thread.

## What gets a comment

Three rules decide what qualifies. Leave everything else alone: most changes need no comment.

1. **Moved.** Code that moved, even unchanged, always gets a `moved` comment on its new place, with `from` naming where
   it came from. Say whether it changed on the way.
2. **Out of scope.** A change the ticket's scope does not ask for always gets an `outOfScope` comment, such as a
   drive-by fix or a debug line. Say why it is in this PR.
3. **Not obvious.** A change whose reason a reviewer could not see from the code gets a `why` comment. Density decides
   how far down this list you go:
    - `light`: only reasons a reviewer would very likely ask about.
    - `normal`: also reasons a reviewer might ask about.
    - `heavy`: also anything a newcomer to the code might not get.

Density never limits moved or out-of-scope comments.

## Write a comment

- **One or two sentences of why.** Say why the change exists, not what it does: the reviewer can read the code. "Two
  retries keep a failed sync under the 30 second timeout the sync service enforces."
- **No tag, no sign-off.** Do not write `Moved:` or `Out of scope:`: the page and the post add the bold tag from
  `kind`. Add no sign-off and no AI mark. The author approves every comment before it is posted.
- **Real facts only.** A reason is a claim the reviewers will trust. Read the code, the ticket or the history first.
  When you cannot find the reason, say what you can confirm, or ask the author in a reply.
- **On the changed lines.** `anchor` is `{ file, side, start, end? }`, on the new side, or `side: "old"` for removed
  code. The lines must be in the snapshot's diff, or the event is refused.
- **Ids are yours.** Give each annotation an id such as `a1`, and keep it when you redraft. Sending the same id again
  redrafts it.

Send comments as `annotation.upsert { annotation: { id, kind, anchor, text, from?, opinion? } }`, a few per batch, so
the page fills as you go.

## Keep your opinions apart

An annotation explains the author's change. Your own view on the change is not part of it:

- An opinion about lines that have a comment goes in that annotation's `opinion`. The card folds it under "The agent's
  opinion, never posted", with a Rework button.
- An opinion about lines with no comment is its own annotation with `kind: "suggestion"`, the opinion in `text`.

Neither is ever posted. Keep opinions to what is worth a rework: a leftover debug line, a change that belongs in
another PR, a refactor the author might want before review.

## The loop

<!-- Generated by `pnpm generate:blocks-doc` from src/shared/loopDoc.ts. Do not edit by hand. -->

Every turn is: emit what changed with `planroom_emit`, then `planroom_wait({ after })` for the author's next events.

- Handle events strictly in `seq` order and remember the highest `seq` you handled. Pass it as `after`.
- A wait that times out returns `{ events: [], timedOut: true }`: wait again. When `more` is true, wait again at once.
  Leave `timeoutSec` unset: every early return is a whole turn spent on nothing.
- When this session was launched with channels
  (`claude --dangerously-load-development-channels server:planroom-annotate`), events that arrive while you are not
  waiting are pushed to you as `<channel source="planroom-annotate" seq="…" kind="…">` messages. They are the same
  events `planroom_wait` returns: skip any `seq` you already handled, then carry on from the highest one.
- Batch related events in one `planroom_emit`. A malformed batch applies nothing and lists every problem by path: fix it
  and send it again.
- A block whose config fails is still stored, shown as an error card and listed in `blockProblems`. Fix it in place,
  never by sending a second one: re-send a reply's blocks with `comment.edit { messageId, blocks }`, the message id the
  problem names (`C-1.2 blocks[0]`). `comment.edit` also rewrites a reply's `text`; `comment.reply` returns the new
  message's id as its `ref`.
- Before work the page cannot see, like reading the code, say so with `doing`, words that follow "Agent":
  `planroom_emit({ events: [], doing: "reading the ticket" })`. Send it in the same message as the first tool call of
  that work, or add it to a batch you are sending anyway: an emit made on its own costs a whole turn. It shows until
  your next `planroom_wait`.

<!-- End of generated loop rules. -->

## Rework the code

The author pushes back on a change, or presses Rework on your opinion. When `rework` is on:

1. Edit the files in `repoRoot`, the author's own checkout. Do not commit.
2. Send `snapshot.take { reason }` in your next batch. The server snapshots the working copy without touching the
   branch, the index or any file. A batch takes its snapshot first, so redrafts in the same batch sit on the new code.
3. Read the result's `snapshot`. It lists the comments that `moved` with their lines, those `flagged` because their
   lines changed, and those `orphaned` because their lines are gone.
4. Redraft or withdraw each flagged or orphaned comment the author has not marked. Leave every kept or reworded comment
   as the author left it.
5. Reply in the pushback thread with what you changed.

When the author pushes back on an out-of-scope change, undo it in this branch. If the author asks, also put it on a new
local branch from the PR's destination branch, and never push that branch.

When `rework` is off, change nothing, and reply with the reason from `rework.off`.

**Caution:** Do not commit or push until a `push.request` arrives. The author decides when the PR gets the new code.

## Handling events

| Event | Do |
| ----- | -- |
| `comment.create`, `thread.reply`, `message.send` | Pushback, a question or a note. Reply with `comment.reply`, and rework the code when it asks for a change (`intent: "change"`). The thread's `anchor.target` says what it is about: `annotation:<id>` is a comment or a suggestion; `note:<id>` is a comment the author wrote; `changed:<path>` is a whole file with no comment; `pull-request` is the whole PR. `anchor.lines` holds lines the author picked on a card, with their code in `anchor.lines.text`. `attachments` holds what the author pasted: Read each image at its `path`. |
| `thread.edit`, `thread.delete` | The user rewrote their message `messageId` (its new words are in `text`) or took it back before you replied. Answer the message as it is now, or drop the reply you were writing; `thread: true` means the whole thread is gone. |
| `scope.edit` | The author corrected the scope. Add out-of-scope comments it now calls for, and withdraw those it no longer does. Leave every comment the author kept or reworded as it is. |
| `density.set` | Add or withdraw `why` comments to match the new `density`. Keep every moved and out-of-scope comment, and every comment the author kept or reworded. |
| `annotation.mark` | The author dropped, restored or reworded a comment. Leave their choice alone, and do not redraft a reworded one. It never ends a wait on its own. |
| `push.request` | Commit the working copy as one commit with a short message, push it to `branch`, then send `snapshot.take`. Tell the author in chat what you pushed. |
| `review.retarget` | The author switched this branch's annotation to its new pull request, `target`. The comments now post there. Nothing to redo. |
| `annotate.posted` | Post finished. Say how many of `total` comments are on the PR. With `failed` non-empty, the author retries from the page. |
| `session.end` | The author ended the annotation, and its snapshots are deleted. Stop. |

Use `annotation.withdraw { id, reason }` to take back a comment that no longer qualifies. A withdrawn comment that comes
back with `annotation.upsert` keeps the author's drop.

## Post and finish

The author posts from the page; you never post. Post sends each kept comment live and then resolves it, so reviewers
read it as a note, not an open question. It sends no summary and no tasks, and posts only once the PR has the last
snapshot's code. A comment that posted but did not resolve shows as failed, and Retry only resolves it. A branch with no PR copies the comments as Markdown instead, or the
author switches it to its PR once one is open.

Once every comment is posted, the annotation is read-only, but the author can still message you: keep waiting. Only
`session.end` closes the session. Every Planroom tool then answers that no annotation is open: do not call them again
unless the user asks you to annotate again.
