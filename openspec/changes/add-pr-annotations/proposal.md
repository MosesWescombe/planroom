# Proposal

## Why

Reviewers often have to ask why a line changed. The author knows, but the reason is not on the PR. The author needs a quick way to put a short why-note on the lines that need one, while still able to fix code that a note shows should not be there.

## What Changes

- Add a fifth session kind, `annotate`, with its own `planroom-annotate` MCP server and skill, beside plan, ask, review and pitch.
- The author runs it on a branch or an open PR. The agent finds the ticket, shows the scope it took on a scope card the author can correct, then drafts short why-comments.
- Only three kinds of comment qualify: a reason that is not obvious, moved code and a change outside the ticket's scope. Moved and out-of-scope comments open with a bold tag. A density setting (light, normal, heavy, default normal) decides how far down the not-obvious list the agent goes.
- Comments carry no sign-off and no AI mark. The author keeps, rewords or drops each one, and a drop is one click or one key and can be undone.
- The agent's own opinions sit folded on the comment's card with a Rework button. An opinion about lines with no comment gets a card of its own. Opinions are never posted.
- Live rework: the author pushes back on a change, the agent edits the checkout and signals, and the server snapshots the working copy with a throwaway git index. The page rebuilds the diff, moves each comment with its lines and flags a comment whose lines changed.
- The page shows only the changes that have a comment, as cards with a code excerpt, as Review's comments do. Files with no comment are listed by name only.
- Post creates each kept comment live on Bitbucket or Azure DevOps and resolves it, with no summary comment and no tasks. Post waits until the PR has the last snapshot's code.
- Lift the placement half of Review's comment derivation, the posting loop and the diff routes into shared code that both kinds call. Review's behaviour does not change.
- Register `planroom-annotate` in `planroom install` and remove it in `planroom uninstall`.

## Capabilities

### New Capabilities

- `annotation-sessions`: the `planroom-annotate` session: its server and skill, opening on a branch or PR, the scope card, resuming and the agent and page records.
- `annotation-comments`: what a comment is: the three kinds, tags, length, density, no sign-off, dropping, the agent's opinions and what the page shows.
- `annotation-rework`: live rework: pushback, snapshots of the working copy, comments following their lines and the flags.
- `annotation-posting`: Post: the head check against the last snapshot, Commit and push, live comments with no summary, placement, retries and the copy for a branch with no PR.

### Modified Capabilities

- `tool-installation`: install registers, links and uninstalls the `planroom-annotate` server and skill.

## Impact

- **`src/shared/state.ts`, `src/shared/events.ts`, `src/shared/tools.ts`, new `src/shared/annotate.ts`**: the `annotate` kind, the `state.annotate`, `state.annotations` and `state.annotationMarks` records, annotate events and page requests, and the `planroom_annotate` input.
- **`src/shared/review.ts`**: the placement half of `deriveComments` becomes a function over an anchor and a text, used by both kinds.
- **`src/server/posting.ts`**: `postRound` becomes a posting loop over derived comments, with the head check as a strategy.
- **`src/server/worktree.ts`, `src/server/lineIndex.ts`, `src/server/review.ts`**: the snapshot builder, `index.moves` and the diff, search and folder routes reading the current diff's ends through a small interface.
- **`src/server/mcp.ts`, `session.ts`, `agentApply.ts`, `pageApply.ts`, `http.ts`, `install.ts`, `src/cli.ts`**: the `planroom-annotate` server and `--annotate` flag, opening and resuming, annotate events, snapshots and their refs, and registration.
- **`src/ui/annotate/`, `src/ui/components/Shell.tsx`, `TopBar.tsx`, `EndSession.tsx`**: the annotate page, built on Review's comment card and code excerpt, and the fifth kind in the shell.
- **`skills/planroom-annotate/`**: the new skill.
- **Dependencies**: none added. The change uses `git` and the existing PR host code.
