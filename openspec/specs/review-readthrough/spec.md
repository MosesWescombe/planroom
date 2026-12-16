# review-readthrough Specification

## Purpose
The line-by-line read-through of a PR or local branch: concept pages in reading order that cover every changed line, test pages, a Housekeeping page, the code views, name search, read tracking, navigation and asking the agent.

## Requirements

### Requirement: The read-through opens only when every changed line is on a page

The agent SHALL lay out the read-through as pages, each holding pieces of code that name a file and a line range. The server SHALL check the layout against the round's diff and SHALL refuse it, naming the files and lines left over, until every added and removed line is in some piece. The read-through MUST NOT open while any such line is on no page. The server SHALL decide which files count as Housekeeping only by the rules in the Housekeeping requirement, and SHALL NOT let the agent drop a line from coverage.

#### Scenario: Lines left over

- **WHEN** the agent submits a layout in which lines 40 to 44 of `src/retry.ts` are on no page
- **THEN** the server refuses it naming `src/retry.ts` lines 40 to 44, and the read-through does not open

#### Scenario: Every line placed

- **WHEN** the agent submits a layout with every added and removed line in some piece
- **THEN** the layout is accepted and the read-through opens

#### Scenario: Refused layout is corrected

- **WHEN** the agent resubmits the layout with the missing lines placed
- **THEN** the second layout is accepted

### Requirement: The agent can restructure the read-through at any time

The agent SHALL be able to send the whole layout again at any time, also once pages are written and the reviewer is reading, to move pieces between pages, split, merge, reorder or remove pages. The new layout SHALL be checked like the first, and refused while any changed line is on no page. A page kept by its id SHALL keep its written words; each piece's note and test case SHALL follow the piece by its id from whichever page it was on; an addition under a piece its page no longer has SHALL move to the page's end; a new page SHALL show as coming until it is written; and a page left out SHALL be removed, its comments kept and shown as detached. A piece whose lines are unchanged SHALL keep its tick wherever it moved. A piece removed, or whose lines changed, SHALL be unticked, together with every piece that shared a changed line with it on the pages as they were. The activity feed SHALL tell the reviewer the read-through was restructured. A reviewer on a removed page SHALL stay at its place, on the page that took it.

#### Scenario: Moving a piece

- **WHEN** the reviewer has ticked a piece and the agent moves it, its lines unchanged, to another written page
- **THEN** the piece shows on that page with its note and is still ticked

#### Scenario: Changing a piece's lines

- **WHEN** the agent re-lays out a ticked piece with other lines
- **THEN** the piece and every piece sharing a changed line with it are unticked

#### Scenario: A new page

- **WHEN** the agent splits a written page into the kept page and a new one
- **THEN** the kept page keeps its words and the new page says it is coming until the agent writes it

#### Scenario: Lines left over after a restructure

- **WHEN** the agent re-lays out the read-through leaving a changed line on no page
- **THEN** the layout is refused naming the line, and the pages stay as they were

### Requirement: Pages run concept pages, test pages, then Housekeeping

The read-through SHALL list its pages in this order: concept pages in the reading order the agent chose, then the test pages, then one Housekeeping page last. The agent SHALL put every concept page in a group, an area of the change read in one sitting, and SHALL lay out the groups so each file and changed method sits in as few groups as it can, each group after the groups whose code it uses. A group's pages SHALL read together, where its first page falls in the agent's order. Test pages SHALL take no group. The server SHALL refuse a layout with a concept page outside a group or a test page in one. Page writers SHALL fill the pages in, up to four at once, and the reviewer SHALL be able to read the first page as soon as it is written, while pages not yet written say they are coming. The review's agent SHALL check each page before it goes up. A concept that needs more than 40 blocks SHALL be split into two pages.

#### Scenario: First page before the last

- **WHEN** the first page has been written and the fifth has not
- **THEN** the first page shows and can be read, and the fifth shows as coming

#### Scenario: Order

- **WHEN** a read-through has three concept pages, a test page and a Housekeeping page
- **THEN** the page list shows the concept pages in the agent's order, then the test page, then Housekeeping

#### Scenario: Grouped order

- **WHEN** the agent orders the concept pages A1, B1, A2 with A1 and A2 in group A and B1 in group B
- **THEN** the page list shows A1, A2, then B1

#### Scenario: Concept page without a group

- **WHEN** the agent lays out a concept page with no group
- **THEN** the layout is refused, naming the page

#### Scenario: Page checked before it goes up

- **WHEN** a page writer returns a page
- **THEN** the page appears only after the review's agent has checked it

### Requirement: A concept page explains, then shows the code

A concept page SHALL open with a short, plain summary of the concept and why it exists and the diagrams and tables that explain it, as a slide does, then show each piece of changed code, a whole method or block, then any related code the agent attached, folded until opened. Each piece SHALL say what it is for, and MAY carry up to four diagrams or tables of its own, shown between what it is for and its code. The words SHALL be short and plain and leave the technical detail to the code.

#### Scenario: Page layout

- **WHEN** the reviewer opens a concept page
- **THEN** a plain summary and its diagrams come first, then the pieces of code, then folded related code

#### Scenario: A piece explained before its code

- **WHEN** a piece has a note and a diagram of its own
- **THEN** the note shows first, then the diagram, then the piece's code

#### Scenario: A piece's diagram that fails its shape

- **WHEN** the agent sends a page whose piece carries a block that fails its schema
- **THEN** the page is stored and the agent is told which piece's block failed

### Requirement: A page shows each file's pieces in one block

On a concept page and a test page alike, every piece of one file SHALL show in a single block for that file, placed where the file's first piece is on the page. The block's header SHALL name the file, open it in VS Code, mark it read once all its pieces are read, and offer a comment on the whole file, and SHALL stay at the top of the view while any of the file shows. Each piece SHALL be a section of the block, in line order, headed by its lines, with its own words, diagrams, code, read tick and fold as before. Pieces of one file on different pages SHALL stay apart.

#### Scenario: Imports and a method of one file

- **WHEN** a page holds a method of `src/send.ts`, a piece of `src/b.ts`, then the imports of `src/send.ts`
- **THEN** `src/send.ts` shows once, first, its imports then its method as two sections each with its own note, then `src/b.ts`

#### Scenario: File read

- **WHEN** the reviewer ticks the last unread piece of a file on a page
- **THEN** the file's header shows it read

### Requirement: Each piece shows as it is now or as a diff

Every piece SHALL be viewable in two ways, with a switch on each piece. *As it is now* SHALL show the code as it stands in the reviewed commit, highlight the line numbers that changed, show a marker where lines were removed, and show the code a change replaced, from a dot on its first line, or the lines a marker stands for, on click, as a code window highlighted and numbered as the lines were, in a box floating by the dot or marker that scrolls for long code and closes on Escape or a press outside it. *As a diff* SHALL show the familiar diff widened to the whole method or block, each line numbered with its old and its new line number, a changed line marked with its sign, and the words that changed inside a changed line marked as well where the line pairs with the one it replaced. Above and below a piece, "Show 10 more lines" SHALL add up to ten more lines of the file around it, as often as there are lines left. A Wrap button on every code window SHALL wrap long lines in every code window rather than scroll them sideways, remembered in this browser. A code view setting of Auto, as it is now or as a diff SHALL choose the starting view: at Auto the agent picks per piece, a rewrite as it is now and a small tweak as a diff, and otherwise the setting fixes it for every piece. Auto SHALL be the starting setting.

#### Scenario: As it is now

- **WHEN** the reviewer views a rewritten method as it is now
- **THEN** the changed line numbers are highlighted and clicking a changed line's dot shows the old code, highlighted with its old line numbers, in a floating box

#### Scenario: Removed lines

- **WHEN** a piece, viewed as it is now, had lines removed
- **THEN** a marker shows where they were and opens a floating box of them, highlighted with their old line numbers

#### Scenario: Switch on a piece

- **WHEN** the reviewer switches a piece from as it is now to as a diff
- **THEN** that piece shows as a diff and other pieces keep their views

#### Scenario: Diff line numbers and changed words

- **WHEN** the reviewer views a piece as a diff in which line 42 changed `3` to `policy.maxAttempts`
- **THEN** the removed line shows its old number, the added line shows 42, and inside them only `3` and `policy.maxAttempts` are marked

#### Scenario: More lines around a piece

- **WHEN** the reviewer presses "Show 10 more lines" above a piece on lines 40-72
- **THEN** lines 30 to 39 of the file show above it, unmarked

#### Scenario: Wrap long lines

- **WHEN** the reviewer presses Wrap on a code window
- **THEN** every code window wraps its long lines, and still does after a reload

#### Scenario: Setting fixes the view

- **WHEN** the code view setting is as a diff
- **THEN** every piece starts as a diff, whatever the agent would have picked

### Requirement: Clicking a name shows its definition, Ctrl-clicking lists where it appears

Clicking any name in a piece of code SHALL list the whole-word matches of that name in the reviewed commit whose line reads as declaring it (a class, type, function or variable, matched by the line's shape rather than by a compiler), each with its line of code. Ctrl-clicking or Cmd-clicking a name, or switching the list, SHALL list every whole-word match of that name instead, as a plain-text search of tracked files only. Either list SHALL show at most 200 matches and SHALL say when it was cut short.

#### Scenario: Definition shown

- **WHEN** the reviewer clicks `RetryPolicy`
- **THEN** the line `export interface RetryPolicy {` is listed and the lines that only use `RetryPolicy` are not

#### Scenario: Matches listed

- **WHEN** the reviewer Ctrl-clicks `RetryPolicy`
- **THEN** every whole-word match of `RetryPolicy` in tracked files at the reviewed commit is listed with its line of code

#### Scenario: Whole words only

- **WHEN** the reviewer Ctrl-clicks `send` and a file holds `sendAll`
- **THEN** the `sendAll` line is not listed

#### Scenario: Cut short

- **WHEN** a name has more than 200 matches
- **THEN** the list shows 200 and says it was cut short

### Requirement: A repeated edit shows one example and one line per other place

When the same edit is made in several places, the page SHALL show one example in full, then one line per other place saying where it is and anything that differs from the example. A place identical to the example SHALL count as read with the example. A place that differs SHALL be flagged and SHALL need to be opened before the repeat counts as read.

#### Scenario: Ten-place rename

- **WHEN** one rename is made in ten places and all are identical
- **THEN** the page shows one example and nine one-line places, and ticking the example counts all ten as read

#### Scenario: A place that differs

- **WHEN** one of the ten places also changes an argument
- **THEN** that place is flagged with what differs and the repeat is not read until it is opened

### Requirement: Moved code shows once

Code moved from one file or place to another SHALL show once as moved, from where to where, with only what changed on the way highlighted, and SHALL count as read in both places when ticked once. A moved block SHALL be a removed block and an added block of three or more lines that match.

#### Scenario: Moved function

- **WHEN** a ten-line function moves from `src/a.ts` to `src/b.ts` with one line changed
- **THEN** it shows once as moved from `src/a.ts` to `src/b.ts` with that one line highlighted

#### Scenario: Counts in both places

- **WHEN** the reviewer ticks the moved block
- **THEN** both its old and new places count as read

### Requirement: Tests have their own pages after the code pages

Tests the PR added or changed SHALL sit on their own pages after all code pages, grouped by what they test, with one entry per test case. A file SHALL count as a test file by its name or folder (`.test.`, `.spec.`, `test/`, `tests/`, `__tests__/`), and the agent MAY move a file in or out of the test pages when the names mislead. Each entry SHALL show as a title, as pseudo code or as real code, switchable per entry, and the starting choice SHALL come from a tests setting that starts at pseudo code. The pseudo code SHALL be written while the read-through is prepared, so switching views is instant. An entry SHALL count as read when ticked, whichever view it is in, including a title only.

#### Scenario: Grouped by what they test

- **WHEN** the PR adds four test cases for the retry policy and two for the sender
- **THEN** the test pages show two groups, each case as its own entry

#### Scenario: Setting and switch

- **WHEN** the tests setting is title and the reviewer switches one entry to real code
- **THEN** that entry shows real code and the others show titles

#### Scenario: Title only counts as read

- **WHEN** the reviewer ticks an entry shown as a title
- **THEN** it counts as read

#### Scenario: Instant switch

- **WHEN** the reviewer switches an entry from title to pseudo code
- **THEN** the pseudo code shows at once without waiting for the agent

### Requirement: Housekeeping lists what needs no line-by-line read

The Housekeeping page SHALL come last and SHALL list by file the known lock files, files marked generated in `.gitattributes`, binary files and hunks that change only spacing. Every such file SHALL count as read once the page is opened.

#### Scenario: Lock file

- **WHEN** the PR changes `pnpm-lock.yaml`
- **THEN** it is listed on the Housekeeping page and on no code page

#### Scenario: Counts once opened

- **WHEN** the reviewer opens the Housekeeping page
- **THEN** every file on it counts as read

#### Scenario: Spacing-only hunk

- **WHEN** a hunk changes only indentation
- **THEN** it is listed on the Housekeeping page by its file

### Requirement: Reading is tracked and survives a reload

The reviewer SHALL be able to tick a piece, or a whole page, as read. With auto-tick on, a piece SHALL tick itself once it has been on screen for 10 seconds and its end has been on screen as well, or once the reviewer comments on it. Auto-tick SHALL be a setting that starts on. The page list SHALL show how much of each page has been read and the top of the page SHALL show how much of the whole change has been read. Ticks SHALL be saved with the review and SHALL be restored when the page reloads. Code on more than one page SHALL share its read status: a piece SHALL count as read on every page once each changed line it covers is on pieces ticked read, and unticking a piece, or anything else that unticks it, SHALL also untick every piece that shares a changed line with it.

#### Scenario: Code on two pages

- **WHEN** the same lines are pieces on two pages and the reviewer ticks one of them
- **THEN** the other counts as read too, and unticking either leaves both unread

#### Scenario: Auto-tick on time

- **WHEN** auto-tick is on, a piece has been on screen for 10 seconds and its last line has been on screen
- **THEN** the piece is ticked

#### Scenario: Long piece not read to its end

- **WHEN** auto-tick is on and the top of a piece three screens tall has been on screen for a minute, but never its end
- **THEN** the piece is not ticked

#### Scenario: Auto-tick on comment

- **WHEN** auto-tick is on and the reviewer comments on a piece
- **THEN** the piece is ticked

#### Scenario: Auto-tick off

- **WHEN** auto-tick is off and a piece has been on screen for a minute
- **THEN** the piece is not ticked

#### Scenario: Survives a reload

- **WHEN** the reviewer has ticked three pieces and reloads the page
- **THEN** the three pieces are still ticked and the progress counts match

### Requirement: Every page and file can be found from the side

A list down the side SHALL show every page in order, code pages under their group's heading then test pages under a Tests heading, with how much of each has been read. A concept page SHALL name its group above its title. A By file view SHALL list each changed file and the pages its lines are on. The list SHALL scroll to keep the page on show in view, and a read page SHALL show a tick as well as its colour. A slim bar SHALL stay pinned to the top of the page as it scrolls, naming the page by number, of how many, and its title, with how many of the changed lines are read. Switching to another tab and back SHALL put the reviewer back where they were on the page. The last page SHALL offer the way on to the review, in place of Next page, when the round has findings to react to.

#### Scenario: Page list

- **WHEN** the read-through is open
- **THEN** the side list shows each page in order under its group's heading, with its read progress

#### Scenario: Pinned bar

- **WHEN** the reviewer scrolls down page 7 of 23
- **THEN** a bar at the top of the view still reads "Page 7/23", the page's title and the lines read of the change

#### Scenario: Place kept across tabs

- **WHEN** the reviewer, halfway down a page, opens the Comments tab and comes back
- **THEN** the page shows where they left it

#### Scenario: On to the review

- **WHEN** the reviewer reaches the last page and the round has findings
- **THEN** "On to the review" takes them to the Review tab

#### Scenario: By file

- **WHEN** the reviewer opens the By file view and picks `src/send.ts`
- **THEN** the view lists the pages that hold lines of `src/send.ts`

### Requirement: The keyboard reads the change piece by piece

While no field or dialog has the keys, the left and right arrows SHALL turn to the previous or next page, as they move slide to slide in the deck, whichever file of a page is on show. Page Down and Page Up SHALL bring the next or previous piece to the top of the page, and past the last or the first piece SHALL go on to the next or previous page. The arrow keys SHALL scroll a step at a time and SHALL stop at the end of the current piece, or its start going up; pressed on, they SHALL pull the page a little way, then go on to the next piece, or the previous one, and a pull let go short SHALL spring back. With reduced motion the press after the stop SHALL go on at once. Space SHALL tick the piece nearest the middle of the view read, when it is not, and fold it to its header and what it is for, or open it again. The current piece SHALL be the one the keys last went to, or the one clicked in, while it is in view, else the one at the top of the view. The keys SHALL be listed under the read progress.

#### Scenario: Page Down

- **WHEN** the reviewer presses Page Down on the last piece of a page
- **THEN** the next page opens

#### Scenario: Arrows turn the page

- **WHEN** the reviewer presses the right arrow on page 3
- **THEN** page 4 opens, and the left arrow goes back to page 3

#### Scenario: Pulling past a piece

- **WHEN** the arrow keys reach the end of a piece and the reviewer holds the down arrow
- **THEN** the page pulls a little way, then the next piece comes to the top

#### Scenario: Space

- **WHEN** the reviewer presses Space on an unread piece
- **THEN** the piece is ticked read and folds to its header and what it is for

### Requirement: The reviewer can comment on a line or a range

The reviewer SHALL be able to select code in a piece, with the mouse or with Shift and the arrow keys, Home or End, or pick lines by clicking a line number and Shift-clicking another for a range, and write a comment under them. A line number SHALL show a small plus while its line is hovered. The comment SHALL be on every whole line the selection touches. A comment not added yet SHALL be kept in this browser for those lines, so it comes back when the reviewer picks them again or reloads, and Escape or Cancel SHALL ask before throwing typed text away. Deleting one of their own comments SHALL offer Undo for a few seconds, as the Comments tab does, which brings the comment back as it was, in its place among the comments on its line. A comment, finding or question under a line SHALL show in the page's font, wrap to the width of the code's window and stay in view while the code scrolls sideways, and a comment SHALL render as Bitbucket will post it. On the example of a repeated edit the comment SHALL cover every place of the repeat unless the reviewer ticks "only here", which makes it about that place alone.

#### Scenario: Comment on a line

- **WHEN** the reviewer selects part of line 15 of a piece and writes a comment
- **THEN** a comment anchored to the whole of line 15 is queued

#### Scenario: Comment under a long line

- **WHEN** the reviewer's comment sits under a line wider than the code's window
- **THEN** the comment wraps within the window and does not widen the code

#### Scenario: Click a line number

- **WHEN** the reviewer clicks the number of line 12, Shift-clicks the number of line 18 and writes a comment
- **THEN** a comment covering lines 12 to 18 is queued

#### Scenario: Unsent comment kept

- **WHEN** the reviewer types a comment on line 8, reloads the page and picks line 8 again
- **THEN** the comment box holds what they typed, and Escape asks before discarding it

#### Scenario: Undo a delete

- **WHEN** the reviewer deletes their comment under line 8 and presses Undo within a few seconds
- **THEN** the comment is saved again under line 8, with its text and task

#### Scenario: Select a range

- **WHEN** the reviewer selects from the middle of line 12 to the middle of line 18 and writes a comment
- **THEN** a comment covering lines 12 to 18 is queued

#### Scenario: Comment on a repeat example

- **WHEN** the reviewer comments on the example of a ten-place repeat
- **THEN** the comment covers all ten places

#### Scenario: Only here

- **WHEN** the reviewer ticks "only here" on a comment on that example
- **THEN** the comment is about that place alone

### Requirement: The reviewer can comment on a whole file

The reviewer SHALL be able to comment on a whole file from its header on a read-through page. The comment SHALL be on the file and no line of it, SHALL post to Bitbucket on the file alone, and SHALL show under the file's header, where the findings on the whole file also show once the findings may show.

#### Scenario: Comment on a file

- **WHEN** the reviewer comments on `src/send.ts` from its header
- **THEN** a comment on the whole of `src/send.ts` is queued and shows under the header, and posts on the file with no line

### Requirement: The reviewer can ask the agent about lines

Each page SHALL have a thread with the agent. The reviewer SHALL be able to select code on one or more lines and ask about it, and the thread SHALL carry the selected file, the lines the selection touches and exactly the code selected. Any other words on the page, such as a piece's file name, SHALL be selectable to ask about the page, quoting them. The agent SHALL answer in the thread and MAY add an explanation or more code to the page, which SHALL be marked as added at the reviewer's request. An addition MUST NOT change anything the page already showed; restructuring the read-through is not an addition. When an addition changes a piece the reviewer had ticked, that piece SHALL be unticked. When the agent answers a question, the pieces it is about SHALL be unticked: those holding the lines it asks about, or every piece of the page when it asks about the page's words or the whole page.

#### Scenario: Ask and answer

- **WHEN** the reviewer selects `lock.acquire()` on line 14 and asks why a lock is needed
- **THEN** the agent receives the question with that file, line 14 and the code `lock.acquire()`, and its answer appears in the page's thread

#### Scenario: Ask about a file name

- **WHEN** the reviewer selects `src/send.ts` in a piece's header and asks about it
- **THEN** the agent receives a question on that page quoting `src/send.ts`, listed with the page's questions

#### Scenario: Addition marked

- **WHEN** the agent answers by adding a caller's code to the page
- **THEN** the added code shows on the page marked as added at the reviewer's request

#### Scenario: Existing content unchanged

- **WHEN** the agent adds a block to a page
- **THEN** every block the page showed before is unchanged

#### Scenario: Ticked piece changed

- **WHEN** an addition changes a piece the reviewer had ticked
- **THEN** that piece is unticked

#### Scenario: Answered question unticks its piece

- **WHEN** the reviewer had ticked a piece and the agent answers a question on its lines
- **THEN** that piece is unticked, and the page's other pieces stay ticked

### Requirement: Pages are written by page writers and test pseudo code by one small-model session

The review's agent SHALL lay out the pages, then brief page writers on the Sonnet model to write a batch of pages each. A single session on the smallest model SHALL write the pseudo code for every test, rather than one session per test.

#### Scenario: Writers in parallel

- **WHEN** the layout has eight concept pages
- **THEN** page writers on Sonnet write them in batches, up to four running at once

#### Scenario: One pseudo-code session

- **WHEN** the PR changes thirty test cases
- **THEN** one session on the smallest model writes the pseudo code for all thirty

### Requirement: The read-through settings are saved on the machine

The read-through's code view, tests and auto-tick settings SHALL be saved on the reviewer's machine in the review preferences with the rest of them, and `planroom_review` and `planroom_state` SHALL return them to the agent. A change SHALL apply at once to pieces not individually switched.

#### Scenario: Settings returned

- **WHEN** the reviewer has set tests to title and auto-tick off and a review opens
- **THEN** the preferences returned to the agent show tests as title and auto-tick off

#### Scenario: Applies at once

- **WHEN** the reviewer changes the code view setting while reading
- **THEN** pieces they have not switched themselves change view at once

### Requirement: A read-through opens on a PR or a local branch

The read-through SHALL open on the same two targets as a review: a Bitbucket Cloud PR or a local branch against its merge base with the default branch. Nothing SHALL be posted for a branch.

#### Scenario: Local branch

- **WHEN** the reviewer reads through a local branch
- **THEN** the pages cover the branch against its merge base and nothing is sent to Bitbucket
