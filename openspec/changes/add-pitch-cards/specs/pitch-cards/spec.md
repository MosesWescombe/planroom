# Spec Delta

## Purpose

Defines the pitch card: one picture that pitches one change to a busy reader, so a senior can decide in under a minute whether to look into it or park it. Covers the shared frame, the four layouts, the card blocks and the limits on a card.

## ADDED Requirements

### Requirement: A pitch card pitches one change on its own

A pitch card SHALL be one picture that pitches one change. It SHALL make sense to a reader who has never used Planroom and never saw the conversation it came from. It SHALL NOT need a plan, a write-up or any question to exist.

#### Scenario: A card stands alone

- **WHEN** a senior opens a card pasted into a ticket, having never used Planroom
- **THEN** the card names the change, says why it matters, rates it and states the one decision it asks for, with no reference to a conversation

#### Scenario: A card needs no plan

- **WHEN** an agent makes a card for an idea in a repo with no Planroom plan
- **THEN** the card is made and nothing asks for a plan, a write-up or answered questions

### Requirement: Every card shares one frame

Every card SHALL carry a kind (feature, refactor, tooling, fix or process), a title, a one-sentence pitch, an assessment of impact, effort and risk, and the one decision it asks for. The ask SHALL be one of spike, choose, fyi or yesno. The assessment MAY also say whether the change can be undone. The kind SHALL set the card's colour edge and icon.

#### Scenario: Complete card

- **WHEN** an agent sends a card with a kind, title, pitch, assessment and ask
- **THEN** the card is accepted and draws with the kind's colour edge and icon

#### Scenario: Missing ask

- **WHEN** an agent sends a card with no ask
- **THEN** the card is refused naming the missing ask

### Requirement: The agent picks one of four layouts

A card SHALL use one of four layouts: `brief`, `beforeAfter`, `scorecard` or `banner`. The agent SHALL pick the layout that makes the case fastest. The kind of change MUST NOT decide the layout. Every layout SHALL take the blocks it shows from the card's one list of up to four blocks, so switching layouts never drops a block. The `brief` layout SHALL be the default and SHALL show all the card's blocks, and needs two. The `beforeAfter` layout SHALL show the card's first before and after block and the first other block. The `scorecard` layout SHALL show the first one or two blocks and one evidence number. The `banner` layout SHALL show no blocks.

#### Scenario: Default layout

- **WHEN** an agent sends a card with no layout
- **THEN** the card uses the `brief` layout

#### Scenario: Banner with blocks

- **WHEN** an agent sends a `banner` card that holds blocks
- **THEN** the card is accepted, the banner shows none of the blocks, and the card keeps them for the other layouts

#### Scenario: Scorecard shows the first two blocks

- **WHEN** a card with four blocks and an evidence number is drawn as `scorecard` and then as `brief`
- **THEN** the scorecard shows the first two blocks and the brief shows all four

#### Scenario: Kind does not pick the layout

- **WHEN** two `refactor` cards are sent, one as `brief` and one as `beforeAfter`
- **THEN** both are accepted

### Requirement: A layout can report what a card lacks

For any card and layout, Planroom SHALL report whether the card has what the layout needs, or say what is missing in plain words, such as "needs a before and after" or "needs one evidence number". A layout the card cannot fill MUST NOT be drawn as a half-filled card.

#### Scenario: Card fits the layout

- **WHEN** a `brief` card with three blocks is checked against the `brief` layout
- **THEN** the check passes

#### Scenario: Card lacks a part

- **WHEN** a card with no evidence number is checked against `scorecard`
- **THEN** the check fails saying it needs one evidence number

### Requirement: Cards are built from their own small set of blocks

A card SHALL hold blocks only from the card block set: `stats`, `beforeAfter`, `delta`, `flow`, `code`, `options`, `affects`, `unknowns` and `phases`. These SHALL be separate from the write-up's blocks. A card SHALL hold at most four blocks.

#### Scenario: Card block accepted

- **WHEN** an agent sends a card with a `stats` block and an `unknowns` block
- **THEN** both are accepted

#### Scenario: Write-up block refused

- **WHEN** an agent sends a card holding a write-up `riskMatrix` block
- **THEN** the card is refused naming the block type

### Requirement: Cards are always light and 1920 pixels wide

A card SHALL always be drawn in the light theme at 2x, 1920 pixels wide, whatever theme the page uses.

#### Scenario: Dark page

- **WHEN** the page is in dark mode and the user exports a card
- **THEN** the PNG is the light card, 1920 pixels wide

### Requirement: Too-long text is refused, never cut off

Each text field SHALL have a length limit sized to its layout. A card that breaks a limit MUST be refused with the field and its limit named. A drawn card MUST NOT cut text off.

#### Scenario: Title too long

- **WHEN** an agent sends a title longer than 70 characters
- **THEN** the card is refused naming the title and its limit of 70, and nothing is drawn

#### Scenario: Within limits

- **WHEN** every field is within its limit
- **THEN** the card draws with all its text visible
