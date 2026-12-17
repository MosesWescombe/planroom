# plan-writeup Specification

## Purpose
Phase 3 of a planning session: the agent turns the settled answers into a long-form write-up built from typed blocks
the app renders, and the user reviews it section by section, with history and undo, before submitting.

## Requirements

### Requirement: Blocks render from typed configs only

The write-up SHALL be a list of titled sections, each listing its blocks in order. The page SHALL render the block
types `text`, `callout`, `checklist`, `table`, `stats`, `flow`, `rules`, `pipeline`, `hub`, `journey`, `sequence`,
`architecture`, `state`, `schema`, `c4`,
`mindmap`, `compare`, `timeline`, `gantt`, `bar`, `line`, `sankey`, `riskMatrix`, `optionMatrix`, `fileTree`, `code`,
`image`, `mermaid`, `intuition` and `stepThrough`, each from its config with the app's own component. A review session
SHALL also render `yourTake` and `html`, which MUST be refused in any other session. A `compare` side SHALL be a diagram,
a `code` block or an `image` block, whether inline or by block id. An `intuition` SHALL explain a concept before any detail: its
gist in plain words, with an optional everyday analogy mapping each real part to its counterpart, an optional worked
example, an optional illustration and where the intuition breaks down. A `stepThrough` SHALL
pair a `flow` or `sequence` diagram with ordered steps, each lighting up nodes or messages under a caption, advanced by
the arrow keys or buttons. `text` SHALL carry prose as a markdown subset
rendered as elements. Text in any config MUST render as text, never as markup.
Diagrams SHALL be laid out by the app from nodes and edges, tables and relations, tasks or flows, and chart colours
SHALL come from the app's palette. A `schema` relation that names its columns SHALL join those columns' rows and mark
how many sit at each end. A `gantt` task SHALL start at its own offset, else when every task it waits on ends, else when
the task before it ends. An `optionMatrix` SHALL show one column per option and a row per criterion, each cell a score,
a short text or a text with a verdict shown by an icon as well as colour. A `code` block SHALL show a live repo excerpt,
a unified diff or a snippet in the code viewer, highlighted by its language and foldable by indentation. Every block
SHALL support an optional caption, question references and a full-screen view, and no diagram SHALL require a caption or
label. A block marked `technical` SHALL be folded behind a "Technical detail" toggle labelled with its caption, in any
session kind. In the write-up, a diagram, chart or image on a line of its own SHALL take the write-up card's whole
width rather than the text's. In the page, an app-drawn diagram or chart, or a drawn Mermaid diagram, SHALL draw no
smaller than 0.7 of its natural size; where the room is narrower, it SHALL scroll sideways with its hidden edges faded and a hint to open it full
screen. In full screen, diagrams, charts and images SHALL fill the screen, open fitted to it, and zoom and scroll, as
SHALL a pasted image. There a plain wheel or trackpad scroll SHALL pan, while a pinch, Ctrl or Cmd with the wheel, the
zoom buttons, or + and − SHALL zoom, and a hint SHALL say so.

#### Scenario: Zooming a diagram

- **WHEN** the user opens an architecture diagram full screen and pinches to zoom in over one node
- **THEN** that node stays under the pointer, the diagram scrolls in both directions as far as its edges and no
  further, and pressing 0 fits it to the screen again

#### Scenario: Scrolling a zoomed diagram

- **WHEN** the user scrolls a full-screen diagram on a trackpad without pinching
- **THEN** the diagram pans and its zoom level stays the same

#### Scenario: A diagram in a narrow column

- **WHEN** a gantt chart drawn 600 pixels wide sits in a write-up column 380 pixels wide
- **THEN** the chart draws 420 pixels wide and scrolls sideways, its right edge fades, and a line under it says
  "Scroll sideways, or open full screen to zoom"

#### Scenario: A Mermaid diagram in a narrow column

- **WHEN** Mermaid draws a diagram 900 pixels wide in a write-up column 380 pixels wide
- **THEN** the diagram draws 630 pixels wide and scrolls sideways, like the page's own diagrams

#### Scenario: Markup in a config

- **WHEN** a callout's body is `<img src=x onerror=alert(1)>`
- **THEN** the page shows that string as literal text and runs nothing

#### Scenario: Folding a snippet

- **WHEN** a `code` block in snippet mode holds a TypeScript function and the user folds its first line
- **THEN** the function body collapses to one line while its closing brace stays in view, and unfolding restores it

#### Scenario: Diagram without coordinates

- **WHEN** a `flow` block gives three nodes and two edges
- **THEN** the page lays them out in the given direction, painting nodes marked `emphasis: "new"` in the accent style

#### Scenario: Schema diagram

- **WHEN** a `schema` block relates `api_keys.plan_id` to `plans.id` with the default many-to-one cardinality
- **THEN** the line leaves the `plan_id` row and reaches the `id` row, with a crow's foot at `api_keys` and a bar at
  `plans`, and columns marked `added` are painted in the accent style

#### Scenario: C4 view

- **WHEN** a `c4` block holds a person, a container, a database and an external system inside one boundary
- **THEN** the page lays them out top to bottom, the person with a head, the database as a cylinder, the external system
  greyed, each with its kind and technology under its label, and the boundary boxed with its label

#### Scenario: Mind map

- **WHEN** a `mindmap` block has four branches
- **THEN** they split between the left and right of the centre, siblings stack without overlapping, each branch keeps
  one colour, and hovering a node lights it and the path to the centre

#### Scenario: Gantt chart

- **WHEN** a `gantt` task waits on two tasks that end on days 5 and 3
- **THEN** it starts on day 5, a curve joins it to each task it waits on, a zero-length task draws as a milestone, and
  with a `start` date the axis and the table view read as dates

#### Scenario: Sankey

- **WHEN** a `sankey` block sends 9,000 requests into three plans that each split into allowed and 429
- **THEN** the source node is as tall as 9,000, columns run left to right, each band is as wide as its value in its
  source's colour, and a flow that would loop back is refused with its path

#### Scenario: Option matrix

- **WHEN** an `optionMatrix` recommends the first of three options and judges uptime as good, bad and good
- **THEN** the options are the columns with the first one marked "Recommended", and each verdict shows its icon and its
  word for screen readers

#### Scenario: Intuition

- **WHEN** an `intuition` block gives the gist of rate limiting, compares it to a ticket counter with three parts
  mapped to three counterparts, works an example and names one place the intuition breaks down
- **THEN** the gist shows first, then each pair side by side, the example, and the break-down after them, in any
  session kind

#### Scenario: Step-through

- **WHEN** a `stepThrough` has a sequence diagram and three steps, each lighting one message under a caption
- **THEN** the first step shows its caption with that message lit, and the arrow keys or the buttons move to the next

#### Scenario: Technical block

- **WHEN** a `code` block captioned "The retry loop" is sent with `technical: true` beside a plain `text` block
- **THEN** the code shows folded under "Technical detail: The retry loop" until opened, and the text shows unfolded

#### Scenario: Compare with code and image sides

- **WHEN** a `compare` block has a `code` block on its left side and an `image` block on its right
- **THEN** both sides show next to each other under their labels

#### Scenario: Review-only block in a plan

- **WHEN** the agent sends a `yourTake` or `html` block in a planning or ask session
- **THEN** the batch is refused naming the block type and the session kind

### Requirement: Flow boxes say what they are

A `flow` node SHALL draw by its `shape`: a start and an end as pills, a decision as a box with a "?" mark, and a store
as a database. A node's `tone` (ok, error or warning) SHALL colour it, and an error or warning node SHALL also say so in
a word. A node's `detail` SHALL show as a muted second line, and a `code` label SHALL show in code type. A node the
change adds or changes SHALL carry the word "New" or "Changed", and only a fallback edge SHALL draw dashed. A flow's
`path` SHALL name defined nodes, each joined to the next by an edge from it; its edges SHALL draw in the accent and the
rest SHALL fade. A straight left-to-right or right-to-left chain wider than its card SHALL wrap onto more rows and never
scroll sideways.

#### Scenario: A traced decision flow

- **WHEN** a `flow` block has a start, a decision, an error end with a `detail` line and an ok end, and a `path` from
  the start through the decision to the ok end
- **THEN** the page shows the start and both ends as pills, the decision with a "?" mark, the error end in red with the
  word "Error" and its detail line, and the path in the accent with the error end faded

### Requirement: Flows stay worth drawing

The server MUST refuse an agent batch that sends a `flow` of one or two boxes, or a `flow` that highlights more than
two boxes, naming each such flow's path and saying what to send instead. A flow saved before this rule SHALL still
render. The block catalog SHALL open with a table that picks a diagram by the shape of the content, with `flow` last.

#### Scenario: A two-box flow is refused

- **WHEN** the agent sends a `flow` of two boxes in a write-up block
- **THEN** the batch is refused with an issue at that block's `config.nodes` suggesting a text or callout block, and
  nothing in the batch is applied

### Requirement: Rules show ordered checks

A `rules` block SHALL list its checks in order, numbered, each with its condition and its result, and SHALL say that
the first match wins. A result SHALL show its tone (ok, error or warning) by colour and an icon or word, never colour
alone. An `otherwise` result SHALL follow the numbered checks, and an `always` step SHALL close the list as the step
every path ends in. A check the change adds, changes or removes SHALL be marked in words as well as colour.

#### Scenario: Guard clauses as rules

- **WHEN** a `rules` block gives three checks, an `otherwise` and an `always`
- **THEN** the page shows checks 1 to 3 with their results, then "Otherwise" with its result, then the closing step

### Requirement: Pipelines show the data between steps

A `pipeline` block SHALL draw its steps top to bottom, each with its label (in code type when `code` is set) and what it
does, and SHALL show the data after each step on the line to the next, with its `input` before the first step. A step's
`warn` SHALL show beside that data with an icon and words, never colour alone. A step the change adds, changes or removes
SHALL be marked in words as well as colour. A pipeline SHALL fit the width of its card and never scroll sideways: long
labels wrap.

#### Scenario: A chain of calls as a pipeline

- **WHEN** a `pipeline` block gives three steps, each with `out`, and one step with `warn`
- **THEN** the page shows the three steps in a column with each data shape between them and the warning beside its step

### Requirement: A hub shows one thing and its neighbours

A `hub` block SHALL draw its centre with what uses it on one side and what it uses on the other, each neighbour with its
note, and arrows that run from the users into the centre and from the centre out to what it uses. A side with no
neighbours SHALL be left out rather than drawn empty. A neighbour the change adds, changes or removes SHALL be marked in
words as well as colour. On a narrow screen the sides SHALL stack above and below the centre.

#### Scenario: Who uses a module

- **WHEN** a `hub` block gives a centre, two `usedBy` and two `uses` neighbours
- **THEN** the page shows the two users on the left, the centre, and the two it uses on the right

#### Scenario: Only what the centre uses

- **WHEN** a `hub` block gives a centre and three `uses` neighbours but no `usedBy`
- **THEN** the page shows the centre and the three it uses, with no empty "Used by" column

### Requirement: A journey shows screens and the buttons pressed

A `journey` block SHALL draw each step as a small screen with its title, outlining the button pressed on it, with arrows
from each step to the next. A step with `choices` SHALL split into the screens each button leads to, each labelled by
its button. A block too narrow for its columns SHALL stack them top to bottom, each branch keeping its button's label,
and never scroll sideways. A journey that leads back to an earlier step MUST be refused.

#### Scenario: A choice splits the journey

- **WHEN** a `journey` step offers Cancel and Upgrade as choices
- **THEN** the page shows the two screens they lead to side by side or stacked, each labelled with its button

#### Scenario: A journey on a phone

- **WHEN** a three-step journey shows on a screen 390 pixels wide
- **THEN** its steps stack top to bottom in step order, with no sideways scroll

### Requirement: Diagrams curve their edges and follow the pointer

Graph diagrams SHALL draw their edges as smooth curves through the layout's points. Hovering a node SHALL fade every
node and edge except that node, its neighbours and the edges between them, and leaving it SHALL restore the diagram.

#### Scenario: Curved edges

- **WHEN** a `flow` edge bends around a node
- **THEN** it is drawn as one smooth curve from its first point to its last, and a two-point edge stays straight

#### Scenario: Hover highlight

- **WHEN** the user hovers the first of three nodes in a chain
- **THEN** that node, the next one and the edge between them stay lit while the third node and its edge fade

### Requirement: Sections can set blocks side by side

An entry in a section's block list SHALL be either a block id or a row of two or three ids, which the page SHALL show
side by side as columns, stacking them when a column would be too narrow to read. A block in a row SHALL behave as any
other block in its section for review, undo, history and listing checks.

#### Scenario: Side-by-side columns

- **WHEN** a section lists `["intro", ["before", "after"], "notes"]`
- **THEN** the two diagrams sit next to each other between the intro and the notes, without labels or captions

#### Scenario: Missing block in a row

- **WHEN** a section's row names a block the agent has not sent
- **THEN** the batch is refused with the path of that row and column, e.g. `section.blocks[1][1]`

### Requirement: The page lists the decisions

The write-up SHALL end with a Decisions section the page builds from the answered questions in scope, one row per
question in id order: its topic (else its title), the answer in words with any note, a status while the answer needs
review or conflicts, and a link to the question. The agent SHALL NOT write it, and the section SHALL NOT need review
or count toward the submit gate. `planroom_state` SHALL return the rows as `decisions`.

#### Scenario: Decisions from answers

- **WHEN** Q-1 and Q-2 are answered and Q-3 needs review
- **THEN** the write-up ends with a numbered Decisions section of three rows linking each question, Q-3 marked "Needs
  review", listed last in the contents, with no reviewed tick

#### Scenario: No answers, no decisions

- **WHEN** no question has been answered
- **THEN** the write-up shows no Decisions section and the contents list none

### Requirement: Invalid and unknown blocks degrade visibly

A block whose config is invalid SHALL render as an error card listing each error with the raw config and an "Ask agent
to fix" action that sends a fix request naming the block. A block of an unknown type SHALL render its raw config. A
`compare` side that references a missing block id SHALL show the error on that side only.

#### Scenario: Ask agent to fix

- **WHEN** the user clicks "Ask agent to fix" on an invalid `bar` block
- **THEN** the agent receives a fix request with the block id and its validation errors

### Requirement: Agent changes drop reviewed sections to needs review

Each write-up section SHALL have a reviewed tick the user controls. When the agent changes a block the user had
reviewed, that section SHALL become unreviewed and show "changed by agent". The tick is the user's own record: it SHALL
persist with the session and count toward the submit gate, and ticking or unticking SHALL NOT notify the agent.

#### Scenario: Edited after review

- **WHEN** §4 is reviewed and the agent updates its bar chart
- **THEN** §4 shows "Unticked - changed by agent just now" and counts against the submit gate

### Requirement: Checklists and assumptions are answerable in place

Ticking an item in an interactive checklist SHALL persist and notify the agent. Each assumption the agent records SHALL
offer "Confirm", which notifies the agent, and "Correct it", which opens a comment with a change intent. A confirmed
assumption SHALL keep "Correct it" and offer "Undo", which leaves it unconfirmed again and notifies the agent.

#### Scenario: Confirm an assumption

- **WHEN** the user confirms "Limits are per region, not global"
- **THEN** the assumption shows as confirmed and the agent is notified

#### Scenario: Take a confirmation back

- **WHEN** the user presses "Undo" on a confirmed assumption
- **THEN** the assumption is unconfirmed, counts against the submit gate again, and the agent is notified

### Requirement: Agent edits can be undone

Each agent edit to the write-up SHALL offer "Undo edit". Undo SHALL restore the affected blocks to their previous
content as a new revision and notify the agent of what was reverted. Undo SHALL be disabled, with the reason, when any
of those blocks has changed again since. An undo SHALL itself be undoable: the section SHALL show "Undone" with
"Redo", which puts the agent's edit back as a new revision named a redo of that edit, and undoing the redo undoes the
edit again.

#### Scenario: Undo

- **WHEN** the user undoes the agent's edit to §4
- **THEN** §4 returns to its prior content and the agent receives which revision and blocks were reverted

#### Scenario: Redo an undone edit

- **WHEN** the user undid the agent's edit to §4 and presses "Redo"
- **THEN** §4 shows the agent's edit again, the history lists "Redid revision 2", and the agent is notified

#### Scenario: Superseded edit

- **WHEN** the agent edited §4 twice and the user tries to undo the first edit
- **THEN** Undo on the first edit is disabled with "§4 changed again since"

### Requirement: Write-up revisions are browsable and diffable

Every agent batch that changes the write-up SHALL record a revision with its time and the agent's summary. The user SHALL
be able to open any earlier revision read-only and diff any two, seeing added, removed and changed blocks and the text
changes within each changed block.

#### Scenario: Diff two revisions

- **WHEN** the user diffs revision 3 against revision 4
- **THEN** the page lists §4's bar chart as changed, with the Enterprise row's old and new values marked

### Requirement: The contents follow the reading

The write-up's contents rail SHALL mark the section being read as current, following the page as it scrolls, and keep
the last one marked while no section heads the screen.

#### Scenario: Scrolling into the next section

- **WHEN** the user scrolls from §1 until §2 reaches the top of the screen
- **THEN** the contents mark §2 as current instead of §1

### Requirement: The submit gate lists what still needs the user

The submit bar SHALL count unreviewed sections, unconfirmed assumptions, open comments and unresolved questions. The
submit dialog SHALL list each outstanding item with a link to it, and submitting with any outstanding SHALL require an
explicit "Submit anyway", which records the outstanding items with the submission.

#### Scenario: Blocked submit

- **WHEN** §4 is unreviewed and two assumptions are unconfirmed
- **THEN** the dialog reads "Not quite ready" with both items and their links, and "Submit anyway" is the only way on

#### Scenario: Ready submit

- **WHEN** nothing is outstanding
- **THEN** the dialog shows the change id, the files the agent will write and the strict-validation option, ready to submit
