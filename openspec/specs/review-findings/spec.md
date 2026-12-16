# review-findings Specification

## Purpose
The agent's own review of the PR: how findings are produced and verified, when the reviewer first sees them, how the reviewer reacts to each and which views show them.

## Requirements

### Requirement: Review runs at the reviewer's strength and is then verified

As a round opens, the page SHALL ask the reviewer to start its review, offering a strength of none, single, standard or thorough and the subagents' model and effort, pre-filled from their preferences. The strength SHALL start at none when the technique includes the read-through and at standard for the deck alone, and after that at the reviewer's last choice. The AI review and plan review settings SHALL fold under an "Advanced" disclosure that sums up the current choice in one line, a strength of none SHALL hide its model and effort, and the Start button SHALL stay in view at the card's foot. Until the reviewer starts the round, the Walkthrough tab SHALL say "Waiting for you to start" and show no loading bar. The agent SHALL start no `planroom-reviewer` subagent until the reviewer starts the round, then SHALL start them as the chosen strength says, each reading the diff and the worktree and each at the chosen model and effort. The round SHALL record the choice, and `planroom_review` and `planroom_state` SHALL return it. At `none` the agent SHALL start no reviewer and no verify pass, and the round SHALL have no findings. At `single` one reviewer SHALL cover every dimension and verify its own findings. At `standard` one reviewer SHALL cover every dimension and a verify pass SHALL follow. At `thorough` one reviewer SHALL run per dimension (correctness, security, performance, design fit, design principles and tests), splitting the files between them for a large diff, and a verify pass SHALL follow. A verify pass, the same agent told to refute rather than find, SHALL drop every item it cannot confirm from the code. Each surviving item SHALL show its confidence. The agent SHALL report when it has sent its last finding, and until then the Review tab SHALL say the review is still running, so a review that found nothing reads as finished.

#### Scenario: Unconfirmed item dropped

- **WHEN** the security reviewer reports an item the verify pass cannot confirm from the code
- **THEN** the item is dropped and does not appear on the page

#### Scenario: Confidence shown

- **WHEN** an item survives the verify pass with confidence 0.8
- **THEN** its card shows that confidence

#### Scenario: Reviewers wait for the reviewer

- **WHEN** a review opens
- **THEN** the page shows the strength, model and effort from the reviewer's preferences, summed up under Advanced, with a Start button, the Walkthrough tab says "Waiting for you to start" with no loading bar, and the agent starts no reviewer subagent until Start is pressed

#### Scenario: No review hides model and effort

- **WHEN** the reviewer opens Advanced and sets the strength to none
- **THEN** the model and effort for the AI review are hidden, and the summary reads "AI review none"

#### Scenario: Nothing found

- **WHEN** the agent reports the review done without having sent a finding
- **THEN** the Review tab stops saying the review is still running and says it found nothing to raise

#### Scenario: Single strength

- **WHEN** the reviewer starts the round at `single` with model haiku and effort low
- **THEN** the agent starts one reviewer subagent, on haiku at low effort, and no separate verifier

#### Scenario: None strength

- **WHEN** the reviewer starts the round at `none`
- **THEN** the agent starts no reviewer subagent and no verify pass, and the Review tab says no AI review was run rather than that it is still running

#### Scenario: Default for a read-through

- **WHEN** a review opens with the read-through chosen and no earlier choice of strength
- **THEN** the strength starts at none

### Requirement: A finding is an issue, a design opinion or a question

Every finding SHALL be one of three kinds. An issue SHALL carry a severity of blocker, important or minor, evidence, a suggested fix, and a likelihood and impact for the risk matrix. A design opinion SHALL carry the agent's reasoning and the alternative it weighed. A question for the author SHALL be something the code does not explain. Every finding SHALL have an anchor of a file plus a new-file or old-file line range, an optional link to a node in the deck's diagrams, up to four context blocks from the block catalog that show what a reader needs to judge it, and a drafted comment in Bitbucket's Markdown subset. A finding's title SHALL render as inline Markdown, a link shown as its text, and as plain text with its marks dropped where a label shows text only, as on the risk matrix and a diagram pin. Context blocks SHALL show on the finding's card and SHALL never be posted.

#### Scenario: Issue fields

- **WHEN** the agent upserts an issue with severity blocker, likelihood 3 and impact 3
- **THEN** its card shows the severity, evidence and suggested fix, and it appears on the risk matrix at that cell

#### Scenario: Context blocks

- **WHEN** the agent upserts a finding with a code block of its lines and a before-and-after compare
- **THEN** its card shows both under its claim, and the comment it drafts carries neither

#### Scenario: Markdown title

- **WHEN** a finding is titled ``Drop the `as any` cast, see [docs](https://x.test)``
- **THEN** its card shows `as any` as code and "docs" as plain text, with no link, and the risk matrix shows "Drop the as any cast, see docs"

#### Scenario: Invalid anchor

- **WHEN** the agent upserts a finding whose anchor names a file not in the diff
- **THEN** the call is refused naming the anchor

### Requirement: Findings stay hidden until the walkthrough is done

The Review tab SHALL stay locked until the reviewer finishes the walkthrough or presses a visible "skip to findings". A skip SHALL be logged as a page event. Findings MUST NOT appear anywhere on the page before then. When the technique is the read-through alone there is no deck to finish, so the Review tab, if an AI review runs, and the Comments tab SHALL be open from the start.

#### Scenario: Locked

- **WHEN** the deck is published and the reviewer has not finished it
- **THEN** the Review tab is locked and no finding shows on any diagram or in the diff

#### Scenario: Finished

- **WHEN** the reviewer reaches the end of the walkthrough and finishes it
- **THEN** the Review tab unlocks showing the verified findings

#### Scenario: Skipped

- **WHEN** the reviewer presses "skip to findings"
- **THEN** the Review tab unlocks and a skip event is logged

#### Scenario: No deck

- **WHEN** the technique is the read-through alone
- **THEN** the Review and Comments tabs are open at once and no skip is needed

### Requirement: Each finding is agreed, reworded or rejected

Every finding SHALL take Agree, Reword or Reject, and the reviewer SHALL be able to open a thread to argue with the agent first. Agree SHALL queue the agent's drafted comment. Reword SHALL queue the reviewer's text. Reject SHALL take effect at once, as Agree does, and SHALL queue nothing. A reason for a rejection SHALL be optional: an "Add a reason" link beside Reject SHALL open a box, labelled as optional, before or after the rejection. A reason SHALL show on the card and go to the agent, which MAY withdraw or soften related findings before the reviewer reaches them. With no reason, the agent SHALL leave the other findings as they are. Text typed into a rewording or a reason SHALL be kept in the browser until it is sent, so a tab switch or a reload does not lose it, and Cancel or Escape SHALL ask before throwing typed text away. Every finding SHALL need an explicit reaction before comments are previewed.

#### Scenario: Agree

- **WHEN** the reviewer agrees with a finding
- **THEN** the agent's draft is queued as a comment

#### Scenario: Reject with no reason

- **WHEN** the reviewer presses Reject on a finding
- **THEN** the rejection is sent at once with no reason, no comment is queued, the card reads "You rejected it." and the agent leaves the other findings as they are

#### Scenario: Reject with a reason

- **WHEN** the reviewer rejects a finding with the reason "handled in the caller", typed before or after pressing Reject
- **THEN** no comment is queued, the reason shows on the card and the agent receives it

#### Scenario: Typed text survives a tab switch

- **WHEN** the reviewer types half a rewording, switches to the Comments tab and back
- **THEN** the rewording box is open again with the half-typed text in it

#### Scenario: Agent softens related findings

- **WHEN** the agent receives a rejection that undermines two related findings it had not yet shown
- **THEN** it may withdraw or reword them before the reviewer reaches them

#### Scenario: Unreacted finding

- **WHEN** one finding has no reaction and the reviewer opens Comments
- **THEN** the page lists that finding as still needing a reaction

### Requirement: Findings are triaged with keys and filters

On the Review tab, J and K SHALL move focus between the findings shown, and A, W and R SHALL agree with, reword or reject the focused finding, except while the reviewer types or a dialog is open. A hint line on the tab SHALL show these keys. After a reaction, focus SHALL move to the next shown finding with no reaction. Filter chips SHALL show only the findings with no reaction yet, of one severity or of one kind, and combine. Once every finding has a reaction, the tab SHALL offer an "On to comments" button that opens the Comments tab.

#### Scenario: Agree by key

- **WHEN** the reviewer presses J to focus the first finding, then A
- **THEN** the finding is agreed with and focus moves to the next finding with no reaction

#### Scenario: Keys left alone while typing

- **WHEN** the reviewer types the letter a in a rewording
- **THEN** no reaction is sent

#### Scenario: Filter

- **WHEN** the reviewer turns on "No reaction yet" and the minor severity chip
- **THEN** only the minor findings with no reaction show

#### Scenario: On to comments

- **WHEN** the last finding gets a reaction
- **THEN** an "On to comments" button shows under the findings and opens the Comments tab

### Requirement: Findings show in five views, each can be turned off

The page SHALL show findings as badge pins on the deck's flow, sequence and architecture diagrams at each finding's linked node, as cards beside their lines in the code viewer's diff mode for each changed file, as severity and kind charts, as a file heat map with a finding count on each changed file's row, and as a risk matrix from each issue's likelihood and impact. Each view SHALL be turned off by its preference.

#### Scenario: Diagram pin

- **WHEN** a finding links to node `cache` of an architecture diagram
- **THEN** a badge shows on that node

#### Scenario: Beside the diff

- **WHEN** a finding is anchored to lines 40 to 44 of `src/retry.ts`
- **THEN** its card shows beside those lines in the diff view of that file

#### Scenario: View off

- **WHEN** the risk matrix preference is off
- **THEN** the matrix does not render and the other four views still do

### Requirement: Findings show under their lines in the read-through

When an AI review runs, the read-through SHALL show each finding as a card under the lines it is anchored to, in the piece that holds them, for every finding the reviewer may see. The read-through MUST NOT show a finding before the Review tab is unlocked. With the AI review at none, the read-through SHALL show no findings.

#### Scenario: Finding under its line

- **WHEN** a finding is anchored to lines 40 to 44 of `src/policy.ts` and a piece holds those lines
- **THEN** the finding's card shows under those lines in that piece

#### Scenario: No AI review

- **WHEN** the AI review strength is none
- **THEN** no finding shows anywhere in the read-through

#### Scenario: Both techniques

- **WHEN** the technique is both and the reviewer has not finished the deck
- **THEN** no finding shows in the read-through
