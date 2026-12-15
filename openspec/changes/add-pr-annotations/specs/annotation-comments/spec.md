# Spec Delta

## Purpose

Defines what an annotation comment is and how the author shapes it: the three kinds that qualify, their tags and length, the density setting, dropping, the agent's folded opinions and the cards the page shows.

## ADDED Requirements

### Requirement: A comment says why in one or two sentences

Each comment SHALL be one or two sentences that say why the change exists, such as the reason, the ticket it serves or where the code came from. A comment MUST NOT only describe what the code does.

#### Scenario: Why, not what

- **WHEN** the agent drafts a comment for a retry limit of 2
- **THEN** the comment gives the reason for 2 and does not restate that the code sets a limit

#### Scenario: Length

- **WHEN** the agent drafts any comment
- **THEN** the comment is no more than two sentences

### Requirement: Only three kinds of change get a comment

A change SHALL get a comment only when its reason is not obvious, when its code moved, or when it is outside the ticket's scope. Every moved change and every out-of-scope change SHALL get a comment, whatever the density. A moved comment SHALL open with the bold tag "Moved from" and the source file. An out-of-scope comment SHALL open with the bold tag "Out of scope:". A not-obvious comment SHALL have no tag. A change that is none of the three MUST NOT get a comment.

#### Scenario: Out of scope

- **WHEN** the PR fixes a typo in a module the ticket does not name
- **THEN** its comment opens with a bold "Out of scope:" and gives the reason for the fix

#### Scenario: Moved code

- **WHEN** a helper moves from `sync.ts` to `policy.ts` unchanged
- **THEN** its comment opens with a bold "Moved from `sync.ts`" and says why it moved

#### Scenario: Plain why

- **WHEN** a field keeps its old name so the mobile app still parses it
- **THEN** its comment has no tag and says so

#### Scenario: Obvious change

- **WHEN** a change is in scope, not moved and its reason is clear from the code
- **THEN** it gets no comment at any density

### Requirement: A hint finds moves and the agent confirms them

The server SHALL offer the agent a hint of blocks of three or more distinct lines that moved between hunks. The agent SHALL confirm each move by reading the code, and SHALL find smaller moves itself.

#### Scenario: Hint confirmed

- **WHEN** the diff has a block of four lines removed from `sync.ts` and added to `policy.ts`
- **THEN** the hint lists it and the agent writes a moved comment only after reading both places

#### Scenario: Coincidence

- **WHEN** a hinted block turns out to be unrelated lines that look alike
- **THEN** the agent writes no moved comment for it

### Requirement: A density setting decides how many not-obvious comments there are

The page SHALL offer a density setting of light, normal or heavy. Light SHALL cover only reasons a reviewer would very likely ask about. Normal SHALL add reasons a reviewer might ask about. Heavy SHALL add anything a newcomer to the code might not get. A new annotation SHALL start at normal. The page SHALL remember the author's last choice. Changing the setting SHALL ask the agent to add or withdraw not-obvious comments to match, and MUST NOT change a comment the author already kept or reworded.

#### Scenario: Default

- **WHEN** an author with no earlier choice opens an annotation
- **THEN** the density is normal

#### Scenario: Remembered

- **WHEN** the author sets heavy and opens a later annotation
- **THEN** that annotation starts at heavy

#### Scenario: Lowered

- **WHEN** the author moves the density from heavy to light
- **THEN** the agent withdraws not-obvious comments that no longer qualify, keeps every moved and out-of-scope comment, and leaves comments the author reworded as they are

### Requirement: Comments carry no sign-off and no AI mark

A comment MUST NOT end with a sign-off such as "- Claude" and MUST NOT carry any other mark that an agent drafted it. The author approves every comment before it is posted, so it goes up as the author's.

#### Scenario: Drafted comment

- **WHEN** the agent drafts a comment and the author keeps it
- **THEN** the previewed and posted text has no "- Claude", no robot mark and no other AI marking

#### Scenario: No percent-yours meter

- **WHEN** the author rewords a comment
- **THEN** the page shows no percent-yours meter and no sign-off toggle

### Requirement: Dropping a comment is one click or one key and can be undone

Each comment card SHALL have a Drop control that drops the comment in one click, and a key that does the same. A dropped comment SHALL stay on the page, greyed out, in the list's dropped group, so the author can bring it back. A dropped comment MUST NOT be posted. The author SHALL also be able to keep a comment as drafted or reword it in place.

#### Scenario: One click

- **WHEN** the author clicks Drop on a comment
- **THEN** the comment is dropped with no confirmation step and is greyed out

#### Scenario: One key

- **WHEN** a comment card is focused and the author presses the drop key
- **THEN** the comment is dropped

#### Scenario: Bring it back

- **WHEN** the author restores a dropped comment
- **THEN** the comment is kept again and is posted by Post

#### Scenario: Never posted

- **WHEN** the author posts with one comment dropped
- **THEN** no request to the PR's host contains that comment

#### Scenario: Reword

- **WHEN** the author edits a comment's text in place
- **THEN** the card shows the new text and Post sends it

### Requirement: The author can write comments of their own

The author SHALL be able to select lines in a card's code and write a comment on them. A comment the author writes SHALL be posted exactly as written, beside the agent's, with no tag added.

#### Scenario: Own comment

- **WHEN** the author selects lines 12 to 18 and writes "Keep this for the mobile app"
- **THEN** the page shows it as a comment on those lines and Post sends exactly that text

### Requirement: The agent's opinion stays on the card and is never posted

The agent MAY give its own opinion on a change, such as "this could be its own PR", and SHALL keep to a handful. An opinion about a commented change SHALL sit on that comment's card in a folded section the author can open, with a Rework button that asks the agent to rework the code. An opinion about lines with no comment SHALL get a card of its own, listed apart from the comments. An opinion MUST NOT be posted.

#### Scenario: Opinion on a comment

- **WHEN** the agent has an opinion on a changed line that has a comment
- **THEN** the comment's card shows a folded opinion section with a Rework button

#### Scenario: Opinion with no comment

- **WHEN** the agent notes a leftover debug line that has no comment
- **THEN** a suggestion card of its own shows it, listed apart from the comments

#### Scenario: Never posted

- **WHEN** the author posts with three opinions on the page
- **THEN** no request to the PR's host contains any opinion

### Requirement: The page shows only the changes that have a comment

The page SHALL show each comment as a card with the changed lines it sits on and a few lines either side, and SHALL let the author widen the card to the whole change around it. Changes with no comment MUST NOT be shown. Files with no comment SHALL be listed by name only at the end. The page SHALL show a side list of the comments with out of scope first, dropped comments greyed at the bottom, and a count of the comments by kind.

#### Scenario: Only commented changes

- **WHEN** a PR changes four files and two of them have comments
- **THEN** the page shows cards for the two commented files' changes and lists the other two files by name only

#### Scenario: Widen

- **WHEN** the author widens a card
- **THEN** the card shows the whole change around its comment

#### Scenario: Side list order

- **WHEN** the page has two out-of-scope comments, one moved comment and one dropped comment
- **THEN** the side list shows the out-of-scope comments first and the dropped comment greyed at the bottom
