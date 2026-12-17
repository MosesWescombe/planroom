# planning-workspace-ui Specification

## Purpose
The app shell shared by every phase of a planning session: live updates that never disturb the user, honest
connection status, the collapsible side panel, and theming and layout that hold up in dark mode and on narrow screens.

## Requirements

### Requirement: Live updates never disturb the user

Applying an update SHALL re-render only the records whose version increased. It MUST NOT reload the page, move focus,
discard unsaved input in any record, or shift the content the user is looking at when something above it changes size.

#### Scenario: Typing while the agent edits another card

- **WHEN** the user is typing a note in Q-14 and the agent rewords Q-13
- **THEN** Q-13 updates and Q-14's text, caret and focus are unchanged

#### Scenario: Content above the viewport grows

- **WHEN** the agent adds a paragraph to a section above the one the user is reading
- **THEN** the section in view does not move

### Requirement: Connection status is always shown

The top bar SHALL show exactly one status, and the side panel's feed SHALL say it in the same words, from one wording:
waiting for you with the number of open questions to answer, not counting info cards ("Waiting for you · 3 to answer"), editing a named target ("Editing §4"),
working on what it is on ("Drafting the write-up", "Working · 2 subagents"), agent away with the number of events
queued ("Agent away · 2 queued"), in its own colour, with a tooltip saying the agent gets them when it next checks in,
reconnecting, Planroom not answering, read-only, or session ended. What the agent is on SHALL come from the events its
last wait returned, from the agent's own words when it says, or else from the phase. While the agent says its
subagents are running, it SHALL show as working on them, even with a wait parked, and SHALL NOT show as away for up to
30 minutes without a tool call; the side panel SHALL list what each subagent is doing. A thread waiting for the
agent's reply SHALL animate only while the agent can hear the page. After a dropped stream reconnects, the page SHALL
catch up with no missed and no duplicated updates.

#### Scenario: Agent replying to a comment

- **WHEN** the agent's wait returns the user's new comment on §4
- **THEN** the bar shows "Replying to your comment on §4", and the comment's row shows "Agent replying to your comment
  on §4" in place of "Waiting for the agent"

#### Scenario: Agent researching

- **WHEN** the agent sends `doing` "researching how alarms are indexed" and then reads the codebase
- **THEN** the bar shows "Researching how alarms are indexed" until the agent waits again

#### Scenario: Agent working with its subagents

- **WHEN** the agent says two subagents are running, one reading the billing service and one tracing alarm writes,
  and makes no tool call for ten minutes
- **THEN** the bar and the feed show "Working · 2 subagents", not "Agent away", and the side panel lists both tasks

#### Scenario: Agent away

- **WHEN** the agent has stopped checking the page and the user sends two comments
- **THEN** the bar and the feed show "Agent away · 2 queued", the threads' waiting dots stop, and the bar's tooltip
  says the agent gets them when it next checks in

#### Scenario: Stream drops

- **WHEN** the page's event stream drops for ten seconds while the agent upserts two questions
- **THEN** the bar shows "Reconnecting…", then both questions appear once each on reconnect

### Requirement: Losing the server is said plainly

When the page has had no live stream from Planroom for 15 seconds, while connecting or after a drop, it SHALL show a
banner: "Planroom isn't answering. Your text is kept. If the Claude session ended, ask Claude to reopen <change id>."
The page SHALL keep trying to reconnect, also after the browser gives up on the stream, and SHALL remove the banner
once live. Send SHALL be disabled while the stream is not live. A send the browser could not deliver SHALL be described
in plain words, not as the browser's network error. A notice of an error SHALL stay until the user dismisses it; an
info notice MAY go by itself.

#### Scenario: The Claude session ended

- **WHEN** the Claude session serving the page ends without ending the plan, and the user is typing a message
- **THEN** after 15 seconds the banner says Planroom isn't answering and how to reopen the plan, Send is disabled, and
  the message stays in its box

### Requirement: A page and server from different versions say so

The page server SHALL send its Planroom version with every snapshot and browse frame. When that version differs from
the version the page was built from, the page SHALL show a banner naming both versions, saying some actions may fail,
and telling the user to reconnect Planroom with `/mcp` and reopen the page. A server that sends no version SHALL show
no banner.

#### Scenario: An old server serves the upgraded page

- **WHEN** Planroom is upgraded while a Claude session's 1.12.0 server keeps running, and it serves the 1.13.0 page
- **THEN** the page says it is 1.13.0 while its server runs 1.12.0, that some actions may fail, and to reconnect with
  `/mcp` and reopen the page

### Requirement: The side panel collapses

The activity and comments panel SHALL collapse to an icon strip showing activity with a dot while it holds changes
not seen yet, comments with the number of agent replies not opened yet, and a message action, widening the main
column. The expanded Comments tab SHALL show the same unread count. The collapsed state SHALL be remembered in that
browser.

#### Scenario: Collapse

- **WHEN** the user collapses the panel and reloads
- **THEN** the panel is still collapsed and the main column is wider

### Requirement: What is new reaches a user who is not looking

The browser tab's title SHALL start with the number of agent replies not opened yet, as "(2) add-x · Planroom", or
with "Waiting for you ·" while the agent waits on the user. One polite screen reader announcer for the page SHALL say
agent replies and new changes as they arrive, such as "Agent replied on Q-3. 2 new changes.", without showing them.

#### Scenario: A reply while the user is in another tab

- **WHEN** the agent replies to the user's comment on Q-3 while the page is in a background tab
- **THEN** the tab's title starts with "(1)", the Comments tab and the collapsed strip show 1 unread, and a screen
  reader hears "Agent replied on Q-3."

### Requirement: The page layout is adjustable

On a wide screen the navigator rail SHALL collapse to a strip, and the rail and the side panel SHALL each resize by
dragging their inner edge or with the arrow keys on it, a double-click restoring the default. The side panel SHALL
open 380 pixels wide by default. Settings SHALL offer a narrow, normal or wide main column. The wide column SHALL
narrow the open side panel to at most 320 pixels, so the column is wider even with the rail and panel open, and the
panel's remembered width SHALL come back once the column leaves wide. Each choice SHALL be remembered in that browser.

#### Scenario: Adjust and reload

- **WHEN** the user collapses the navigator, drags the side panel wider, chooses the wide column and reloads
- **THEN** the navigator is still a strip, the panel keeps its width and the main column is still wide

#### Scenario: Wide column beside an open panel

- **WHEN** the page is 1440 pixels wide with the rail and a 404 pixel side panel open, and the user chooses Wide
- **THEN** the side panel narrows to 320 pixels and the main column widens, and choosing Normal again puts the panel
  back at 404 pixels

### Requirement: One top row beside the rail

On a wide screen the navigator rail SHALL run the full height of the page with the Planroom brand and the change id
under it at its top, and one row beside it SHALL hold the four phase tabs, then the connection status, settings and End
session. The Directions tabs SHALL sit in a row under it while Directions is open. When the row is tight, the status
SHALL shorten before the phase tabs do. Below 960 pixels the phase tabs SHALL take a row of their own under the menu,
status and settings, and the change id SHALL show in the navigator drawer. The top row's button SHALL read "End
session…" in every phase, since it ends the whole session, and SHALL ask first, saying what ends, with its confirm
button styled as a danger action; only the foot of a validated proposal SHALL read Finish.

#### Scenario: Laptop width

- **WHEN** the page is 1280 pixels wide with the navigator open
- **THEN** one row shows Interrogate, Directions, Write-up and Proposal with their subtitles in full, then the status,
  and the brand with the change id under it heads the navigator

### Requirement: Dark mode

The page SHALL follow the operating system's colour scheme by default and offer a light, dark or system choice that is
remembered in that browser. Every block, diagram, chart and highlight SHALL keep at least WCAG AA text contrast in both
themes. Text field borders, the focus ring, the comment underline and chart series SHALL keep at least 3:1 against
their background, and adjacent chart series SHALL differ in hue. Errors, failed checks and blocker findings SHALL use
danger colours, keeping the agent's colours for the agent's activity.

#### Scenario: Dark system preference

- **WHEN** the operating system prefers dark and the user has made no choice
- **THEN** the page renders in the dark theme, including diagrams and chart series

#### Scenario: A failed check beside agent activity

- **WHEN** a proposal's validation fails while the agent is editing a section
- **THEN** the failed check shows in the danger colour, and the agent's edit marker keeps the agent's colour

### Requirement: Layered surfaces

The page SHALL give each layer its own tone so its parts stand apart: the ground, the navigator, the top row and side
panel, and the cards. In the light theme the cards SHALL be white with a soft shadow on a grey ground, the navigator
SHALL be a step darker than the ground, and a firmer border SHALL divide the panes. The navigator's hover and current
rows SHALL keep a tone of their own against it.

#### Scenario: Question cards on the light theme

- **WHEN** the user opens the questions in the light theme
- **THEN** each question card shows as a white card with a shadow on a grey ground, beside a darker navigator

### Requirement: Narrow layout

Below 960 CSS pixels wide the page SHALL switch to a single column with the navigator and the side panel as drawers,
with no horizontal page scroll and touch targets of at least 44 pixels.

#### Scenario: Phone width

- **WHEN** the page is 390 pixels wide
- **THEN** question cards fill the width, the navigator and panel open as drawers, and nothing scrolls sideways

### Requirement: The page works from the keyboard

The first Tab stop SHALL be a "Skip to content" link that moves focus to the open tab's main column. Opening a drawer on
a narrow screen SHALL move focus into it and make the page around it inert, and closing it SHALL return focus to the
toggle that opened it. Escape SHALL close only the innermost layer: a dialog over a drawer closes before the drawer. A
dialog SHALL start focus on the control it marks as its main one, else its close button. A locked phase tab SHALL stay
reachable by Tab, so its reason can be read, without opening. The side panel's tabs SHALL be one Tab stop that the arrow
keys, Home and End move between. Pressing `?` outside a field SHALL open a Keyboard shortcuts dialog listing every
shortcut that works on that kind of page, and Settings SHALL list the same shortcuts. Every Send button SHALL show the
chosen send key beside it.

#### Scenario: Escape in a dialog opened from the drawer

- **WHEN** the navigator drawer is open, the user opens Settings from it and presses Escape
- **THEN** Settings closes, the drawer stays open, and a second Escape closes the drawer and returns focus to its toggle

#### Scenario: Skipping the top row

- **WHEN** the user presses Tab once on a fresh page and then Enter
- **THEN** focus moves to the main column, past the top row and the navigator
