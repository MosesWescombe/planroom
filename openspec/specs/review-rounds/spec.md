# review-rounds Specification

## Purpose
Re-reviewing a PR after the author pushes: a new round in the same review that covers what changed and follows up on the reviewer's earlier comments.

## Requirements

### Requirement: A moved head starts a new round

Reopening a posted review after the PR head has moved SHALL start round n+1 in the same review folder. The server SHALL move the worktree to the new head and compute the diff from the reviewed commit to it. Each round SHALL record its base and head commits and when it was published and posted.

#### Scenario: New round

- **WHEN** a posted round-1 review is reopened and the PR head has moved to a new commit
- **THEN** round 2 starts in the same review folder with the worktree at the new head and a diff from the round-1 head

#### Scenario: Head not moved

- **WHEN** a posted review is reopened and the PR head is unchanged
- **THEN** no new round starts

### Requirement: A delta deck and read-through cover only what changed

In a new round the agent SHALL write a short delta deck, the same four chapters compressed to what changed, when the round's technique includes the deck, and a read-through whose pages cover only the lines changed since the posted round, when it includes the read-through. The agent review SHALL rerun on the delta at the chosen strength. Read ticks from an earlier round SHALL NOT carry into the new round.

#### Scenario: Delta deck

- **WHEN** the author's push changed two files
- **THEN** the round-2 deck covers those changes in the four chapters in fewer slides than round 1, and findings are for the delta only

#### Scenario: Delta read-through

- **WHEN** the author's push changed two files and the round's technique is the read-through
- **THEN** the round-2 read-through's pages cover only the lines changed since the posted round and every one of those lines is on a page

#### Scenario: Ticks start fresh

- **WHEN** the reviewer had read every piece in round 1 and round 2 begins
- **THEN** no piece in round 2's read-through is ticked

### Requirement: Earlier comments are labelled with the code that shows it

The Comments tab SHALL gain "Your earlier comments", each labelled addressed, partly addressed, not addressed or outdated, with its text shown open and the code that shows it. A comment SHALL be outdated when its lines were removed. The read-through of a later round SHALL also show each earlier comment under the line it was on, or under its file's header when it is on the whole file, with its label and the author's replies, as the findings show under their lines.

#### Scenario: Addressed

- **WHEN** the delta fixes the issue a comment raised
- **THEN** the comment is labelled addressed and shows the changed lines

#### Scenario: Earlier comment in the read-through

- **WHEN** the reviewer reads round 2 and a round 1 comment on `src/send.ts` line 8 is labelled partly addressed
- **THEN** the comment shows under line 8 with "Partly addressed" and the author's replies

#### Scenario: Outdated

- **WHEN** a comment's lines were removed in the push
- **THEN** it is labelled outdated

### Requirement: The author's replies are shown

Each earlier comment SHALL show the author's replies fetched from its Bitbucket thread.

#### Scenario: Reply shown

- **WHEN** the author replied "fixed in 3f2a" to a comment
- **THEN** the reply shows under that comment

### Requirement: Follow-ups are drafted for the reviewer to react to

For comments that are partly or not addressed, the agent SHALL draft a follow-up reply in the earlier comment's thread, which the reviewer agrees with, rewords or rejects as in round one, under the same sign-off rule. The follow-up's card SHALL show the earlier comment's text, its label and the author's replies, so the reviewer judges it without leaving the Review tab.

#### Scenario: Follow-up

- **WHEN** a comment is labelled not addressed
- **THEN** a follow-up draft appears in its thread with Agree, Reword and Reject, signed "- Claude"

#### Scenario: Follow-up shows how the earlier comment stands

- **WHEN** a follow-up replies to a comment labelled partly addressed that the author answered "capped at three for now"
- **THEN** its card shows the earlier comment's text, "Partly addressed" and the author's reply

### Requirement: Threads and tasks resolve only on confirmation

Addressed threads and tasks SHALL be resolved as part of Post, each only after the reviewer has confirmed it.

#### Scenario: Confirmed

- **WHEN** the reviewer confirms an addressed comment and presses Post
- **THEN** its thread and its task are resolved in Bitbucket

#### Scenario: Not confirmed

- **WHEN** a comment is labelled addressed and the reviewer has not confirmed it
- **THEN** Post leaves its thread and task open

### Requirement: Earlier rounds stay readable

A round switcher SHALL keep every earlier round's deck, takes and comments readable.

#### Scenario: Switching

- **WHEN** the reviewer is in round 2 and selects round 1
- **THEN** round 1's deck, takes and comments show as they were
