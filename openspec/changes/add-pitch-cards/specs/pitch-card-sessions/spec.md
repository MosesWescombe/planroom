# Spec Delta

## Purpose

Defines the `planroom-pitch` session: how an agent makes a pitch card for a user, either as a draft on a Planroom page or on the quick path with no page, and how a card is exported, offered, reopened and requested from a plan or an ask.

## ADDED Requirements

### Requirement: Pitch cards have their own server and skill

Planroom SHALL offer pitch cards through their own `planroom-pitch` MCP server and skill, so the user can turn them off without turning off plan, ask or review. The server SHALL offer `planroom_pitch` to open a card, and the shared emit, wait and state tools, and no plan-only tools. While a card is drafted, its working records SHALL live in the repo under `.planroom/pitches/<id>/`.

#### Scenario: Pitch tools

- **WHEN** Claude Code starts the `planroom-pitch` server
- **THEN** it offers `planroom_pitch` and the shared emit, wait and state tools and no plan-only tools

#### Scenario: Turned off

- **WHEN** the user turns `planroom-pitch` off in `/mcp`
- **THEN** plan, ask and review keep working and the agent cannot make a card

### Requirement: A pitch opens a draft page with a card

When the agent opens a pitch with a card, Planroom SHALL serve a page showing the card in the layout the agent picked, with the card's comments, and SHALL return the page URL to the agent. The user SHALL be able to see the card before it reaches a ticket.

#### Scenario: Pitch this

- **WHEN** the user says "pitch this" and the agent opens a pitch
- **THEN** a draft page opens showing the card in the agent's chosen layout

### Requirement: The user comments by dropping a pin on the card

The user SHALL comment by clicking a spot on the card to drop a numbered pin, with the comment beside the card. Planroom SHALL name the part under the pin, such as "the ask", when it can tell. The agent SHALL receive the comment, the spot, the part's name and the card picture. A pin on the card, or in the rail's list of pins, SHALL open its comment thread in a dialog over the card. After a layout pick or a new pin, the card SHALL say "Agent is redrawing…" while the agent works, and SHALL stop saying so when the agent stops working.

#### Scenario: Pin on the ask

- **WHEN** the user clicks the ask and writes "the ask is wrong"
- **THEN** the agent receives pin 1 with that comment, its spot and the part "the ask"

#### Scenario: Pin on empty space

- **WHEN** the user clicks the card's margin
- **THEN** the pin is dropped with no part name and the agent still receives it

#### Scenario: Open a pin

- **WHEN** the user clicks pin 1 on the card
- **THEN** pin 1's comment thread opens in a dialog over the card

#### Scenario: The agent redraws after a pin

- **WHEN** the user drops a pin and the agent starts working
- **THEN** the card says "Agent is redrawing…" until the agent stops working

### Requirement: Layouts can be compared and unavailable ones can be filled

Four layout buttons SHALL sit above the card. When the agent drafts a card on the page, it SHALL write enough for every layout the change allows, so each button can redraw the card. Choosing one the card can fill SHALL redraw the card in that layout. A layout the card cannot fill SHALL be greyed out and say what it needs. Beside it a "Fill it" button SHALL ask the agent to write the missing part, and the card SHALL redraw when the agent sends it.

#### Scenario: Every layout ready

- **WHEN** the agent opens a pitch on the page for a change that has a today and a proposed way of working
- **THEN** the card holds two to four blocks, one of them a before and after, and an evidence number, and no layout button is greyed out

#### Scenario: Switch to a layout that fits

- **WHEN** the user picks `brief` and the card has what `brief` needs
- **THEN** the card redraws as a `brief`

#### Scenario: Layout missing a part

- **WHEN** the card has no evidence number
- **THEN** `scorecard` is greyed out saying it needs one evidence number, with a "Fill it" button

#### Scenario: Fill it

- **WHEN** the user clicks "Fill it" on `scorecard` and the agent sends an evidence number
- **THEN** `scorecard` becomes available and the card redraws

### Requirement: Copy and download file the card

The page SHALL offer Copy, which puts the PNG on the clipboard, and Download, which saves it. Either SHALL also file the card and its source in `~/Planroom/`. Exporting SHALL NOT end the session: the user MAY change the card and export again, and the new export replaces the old file. The session SHALL end only when the user ends it.

#### Scenario: Copy

- **WHEN** the user presses Copy
- **THEN** the PNG is on the clipboard and the card is filed in `~/Planroom/`

#### Scenario: Export again

- **WHEN** the user changes the card after exporting and presses Download
- **THEN** the file in `~/Planroom/` is replaced and the page stays open

### Requirement: The quick path makes a card with no page

When the user says "quick pitch" or asks only for the picture, the agent SHALL open the pitch with `quick: true`. Planroom SHALL draw the PNG, file it with its source in `~/Planroom/` and copy it to the clipboard, with no page. The agent SHALL show the card in chat and give the path of the saved file.

#### Scenario: Quick pitch

- **WHEN** the user says "quick pitch this" on macOS
- **THEN** the PNG is on the clipboard and filed in `~/Planroom/`, and the agent gives its path

### Requirement: The quick path opens the PNG when the clipboard cannot be filled

When Planroom cannot fill the clipboard, such as on Linux without `xclip` or `wl-copy`, the quick path SHALL still save the PNG, show it in chat and say where it is, and SHALL open the PNG in a browser.

#### Scenario: No clipboard tool

- **WHEN** a quick pitch runs on Linux with neither `xclip` nor `wl-copy`
- **THEN** the PNG is saved and opened in a browser, and the agent says where the file is

### Requirement: An agent makes a card when asked and may offer one

The agent SHALL make a card when the user asks, for example "pitch this". It MAY offer a card when it spots an idea worth pitching during other work, and MUST NOT make one without the user's yes.

#### Scenario: Offer

- **WHEN** the agent spots a refactor worth pitching while fixing a bug
- **THEN** it offers to make a card and makes nothing until the user agrees

#### Scenario: Asked

- **WHEN** the user says "make a pitch card for splitting app.css"
- **THEN** the agent drafts a card without asking again

### Requirement: A saved card can be reopened

The user SHALL be able to ask an agent to reopen any card in `~/Planroom/`, and it SHALL open on a page again from its saved source. Reopening in the same repo SHALL bring back the card's comments.

#### Scenario: Reopen

- **WHEN** the user asks to reopen `2026-12-14 planroom split-app-css`
- **THEN** a draft page opens with that card from its source

### Requirement: A plan or an ask can end with a pitch card

A tick box, "Also make a pitch card", SHALL sit beside "Accept proposal" on a plan and beside "Done" on an ask. When it is ticked, accepting or finishing SHALL send the flag with the closing event, as `proposal.accept` or `ask.done` with `pitchCard` set. The agent SHALL then draft a card from what the plan or ask settled and open it on a pitch page, naming the change or ask it came from. When `planroom-pitch` is turned off, the agent SHALL say so and make no card.

#### Scenario: Accept with the box ticked

- **WHEN** the user ticks "Also make a pitch card" and accepts a plan
- **THEN** the agent is told `pitchCard` is set and opens a pitch page with a card summing up the plan

#### Scenario: Done with the box ticked

- **WHEN** the user ticks the box and finishes an ask
- **THEN** the agent drafts a card from the ask and opens it on a pitch page

#### Scenario: Box not ticked

- **WHEN** the user accepts a plan with the box clear
- **THEN** no card is made

#### Scenario: Pitch server off

- **WHEN** the box is ticked and `planroom-pitch` is turned off
- **THEN** the agent tells the user it is off and makes no card
