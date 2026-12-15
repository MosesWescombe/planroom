# Spec Delta

## Purpose

Defines how Planroom turns a card into a picture: by itself, with no browser, so the page preview and the PNG are one drawing and every machine draws the same card.

## ADDED Requirements

### Requirement: Cards are drawn without a browser

Planroom SHALL draw a card into a PNG on its own, with no browser, no installed fonts and no network. This SHALL work anywhere Planroom runs, including over SSH or on a machine with no Chrome.

#### Scenario: No browser installed

- **WHEN** an agent asks for a card on a machine with no Chrome or Edge and no network
- **THEN** Planroom draws the PNG

#### Scenario: Quick path over SSH

- **WHEN** a quick pitch is made in an SSH session
- **THEN** the PNG is drawn with no display and no browser

### Requirement: Preview and PNG are the same drawing

The preview on the page and the exported PNG SHALL come from the same drawing of the same card, so the page shows the card as the PNG will look.

#### Scenario: Preview matches export

- **WHEN** the user exports a card they previewed on the page
- **THEN** the PNG shows the same layout, text and breaks as the preview

### Requirement: Fonts ship with Planroom

Planroom SHALL ship the fonts a card uses, and every card SHALL use only those fonts. Two machines drawing the same card MUST produce the same layout.

#### Scenario: Same card on two machines

- **WHEN** the same card is drawn on two machines with different installed fonts
- **THEN** both PNGs use the shipped fonts and lay out the same

### Requirement: The part under a point can be named

Given a point on a drawn card, Planroom SHALL name the part of the card under it, such as the title, the ask or a block, when it can tell. It SHALL base this on the same layout as the drawing, so the answer matches what the user sees. A point on empty space SHALL name no part.

#### Scenario: Point on the ask

- **WHEN** the user points at the ask on a drawn card
- **THEN** Planroom names the part as the ask

#### Scenario: Point on empty space

- **WHEN** the user points at the card's margin
- **THEN** no part is named and the point is still kept
