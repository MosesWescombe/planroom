# Spec Delta

## Purpose

Defines live rework: how the author pushes back on a change, how the agent reworks the code and signals, how the server snapshots the working copy without touching the branch, and how comments follow their lines.

## ADDED Requirements

### Requirement: The author can push back and the agent reworks the code

The author SHALL be able to push back on a comment's card, on lines in a card's code, on a whole file listed with no comment, or in a thread about the PR as a whole. Each way to push back SHALL be labelled Change this, the comment type it sends, as everywhere else on the page, and the side panel SHALL file these threads under On the code. The agent SHALL reply in the thread, rework the code when the ask is clear and ask first when it is not. The agent SHALL edit the files in the checkout the session started in.

#### Scenario: Push back on lines

- **WHEN** the author selects lines 40 to 44 in a card and asks to undo them
- **THEN** the agent receives the pushback with the file, the lines and the text, and replies in the thread

#### Scenario: Push back on a file with no comment

- **WHEN** the author pushes back on a file listed by name
- **THEN** the agent receives the pushback for that whole file

#### Scenario: Unclear ask

- **WHEN** the author pushes back with a request that has more than one reading
- **THEN** the agent asks in the thread before it changes any file

### Requirement: Rework needs the PR's branch checked out

Rework SHALL work only when the checkout the session started in has the PR's branch checked out. On any other branch the session SHALL annotate read-only from the branch's last commit, and the page SHALL say that rework needs the branch checked out.

#### Scenario: Other branch checked out

- **WHEN** the session starts on `main` for a PR from `feature/retry-policy`
- **THEN** the page shows the PR's last commit read-only and says rework needs the branch checked out

#### Scenario: Branch checked out

- **WHEN** the session starts on the PR's own branch
- **THEN** pushback and rework are available

### Requirement: The agent signals a rework and the server snapshots the working copy

When a rework is whole, the agent SHALL tell the server, and the server SHALL save the working copy as a snapshot: a commit that no branch points at, holding saved edits and new files and honouring `.gitignore`. Taking a snapshot MUST NOT change the branch, the staging area or any file, and MUST NOT make a commit on the branch. The server MUST NOT watch the repo's files. The first snapshot SHALL be taken when the annotation starts, so edits not yet committed are annotated too. A signal that leaves no change since the last snapshot SHALL make no new snapshot.

#### Scenario: Snapshot after rework

- **WHEN** the agent edits `src/sync.ts` and signals that the rework is whole
- **THEN** the server makes a snapshot of the working copy and the page shows the new diff

#### Scenario: Branch untouched

- **WHEN** a snapshot is taken
- **THEN** the branch's commit, the staging area and every file are exactly as before

#### Scenario: Unsaved start

- **WHEN** the author has uncommitted edits when annotate starts
- **THEN** the first snapshot holds those edits and they are annotated

#### Scenario: Nothing changed

- **WHEN** the agent signals and the working copy equals the last snapshot
- **THEN** no new snapshot is made and the page is unchanged

#### Scenario: Ignored files

- **WHEN** the working copy has a file that `.gitignore` excludes
- **THEN** the snapshot does not contain it

### Requirement: Snapshots are kept until the session ends

Each snapshot SHALL be kept from garbage collection by a ref under `refs/planroom/annotate/<id>/`. Ending the session SHALL delete its refs.

#### Scenario: Kept

- **WHEN** a snapshot is taken and `git gc` runs
- **THEN** the snapshot's commit still exists

#### Scenario: Ended

- **WHEN** the annotation session ends
- **THEN** no ref remains under `refs/planroom/annotate/<id>/`

### Requirement: Comments follow their lines through a rework

After a snapshot, the page SHALL show the diff from the branch's base to the snapshot, and each comment SHALL move to the same code. A comment whose lines are unchanged SHALL move with no flag. A comment whose lines changed SHALL be flagged "code changed". A comment whose lines were removed SHALL drop to the whole file and be flagged. A draft the author has not touched that is flagged SHALL be re-drafted or withdrawn by the agent. A comment the author kept or reworded SHALL keep the author's words, and the agent MAY offer a new draft beside it. The agent SHALL draft comments for new lines by the same rules. The result of the signal SHALL list the moved, flagged and orphaned comments.

#### Scenario: Lines shift

- **WHEN** a comment sits on lines 40 to 44 and the agent removes 6 lines above them
- **THEN** the comment moves to lines 34 to 38 with no flag

#### Scenario: Lines changed

- **WHEN** the agent rewrites the code a comment sits on
- **THEN** the comment is flagged "code changed" and the agent re-drafts or withdraws an untouched draft

#### Scenario: Kept comment keeps its words

- **WHEN** the author reworded a comment and its lines are then rewritten
- **THEN** the comment keeps the author's words, is flagged and may have a new draft offered beside it

#### Scenario: Lines removed

- **WHEN** the agent removes every line a comment sits on
- **THEN** the comment drops to a comment on the whole file and is flagged

#### Scenario: New lines

- **WHEN** a rework adds new lines that need a reason
- **THEN** the agent drafts comments for them by the same rules

#### Scenario: Result lists the changes

- **WHEN** the agent signals a rework that moved two comments and flagged one
- **THEN** the signal's result lists the two moved comments and the flagged one

### Requirement: Pushing back on an out-of-scope change undoes it

When the author pushes back on an out-of-scope change, the agent SHALL undo it on this branch. When the author asks, the agent SHALL also put the change on a new local branch from the destination branch, ready for its own PR. The agent MUST NOT push that branch.

#### Scenario: Undo only

- **WHEN** the author pushes back on an out-of-scope typo fix and asks for nothing more
- **THEN** the agent removes the fix from the working copy and creates no branch

#### Scenario: Own branch

- **WHEN** the author asks for the typo fix to be put on its own branch
- **THEN** the agent creates a local branch from the destination branch holding the fix, and pushes nothing
