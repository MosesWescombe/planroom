# Spec Delta

## Purpose

Defines `~/Planroom/`, the one visible folder on each machine where finished pitch cards and copies of accepted plans are kept and can always be found.

## ADDED Requirements

### Requirement: Finished cards and accepted plans are kept in one visible folder

Planroom SHALL keep finished cards and a copy of each accepted plan directly in `~/Planroom/`, with no subfolders sorted by repo. Planroom SHALL create the folder when it first needs it.

#### Scenario: First export

- **WHEN** a card is exported and `~/Planroom/` does not exist
- **THEN** the folder is created and the card is filed in it

#### Scenario: Cards and plans together

- **WHEN** the user exports a card and accepts a plan
- **THEN** both appear directly in `~/Planroom/`

### Requirement: Names are the date, the repo and a short title

Each item in `~/Planroom/` SHALL be named from the date, the repo folder's name and a short title, such as `2026-12-14 planroom split-app-css.png`, so two repos never clash. The date SHALL be the day the item was first exported or accepted. An accepted plan SHALL be a folder with the same naming.

#### Scenario: Two repos, one change name

- **WHEN** two repos each accept a plan named `add-audit-log`
- **THEN** the two copies sit side by side under different names

#### Scenario: Card name

- **WHEN** a card titled `split-app-css` in the `planroom` repo is first exported on 14 December 2026
- **THEN** its PNG is named `2026-12-14 planroom split-app-css.png`

### Requirement: A new copy replaces the old one

Exporting a card again or accepting a plan again SHALL overwrite its copy in `~/Planroom/` under the same name, and MUST NOT keep versions. The date in the name SHALL stay the first one.

#### Scenario: Export twice

- **WHEN** a card is exported, changed and exported again
- **THEN** one PNG and one source remain, holding the latest version

#### Scenario: Accept twice

- **WHEN** a plan is accepted, reopened and accepted again
- **THEN** the folder holds only the latest copy of the plan under the same name

### Requirement: A card's source is kept beside its PNG

Each card's source SHALL be saved beside its PNG under the same name, and SHALL record the repo and session the card came from, so the card can be reopened and changed later.

#### Scenario: Source saved

- **WHEN** a card is exported
- **THEN** `~/Planroom/` holds the PNG and a source file with the same name

### Requirement: Accepting a plan copies it into the folder

Accepting a plan SHALL copy the plan's files (the OpenSpec change folder, or the Markdown plan) and a readable HTML copy of its write-up into `~/Planroom/`. The HTML SHALL open without Planroom. When no write-up was saved, the plan SHALL be copied without one. Plans accepted before this change MUST NOT be copied until they are accepted again.

#### Scenario: Accept an OpenSpec plan

- **WHEN** the user accepts `add-api-rate-limiting` with a saved write-up
- **THEN** `~/Planroom/` holds a folder with the change's proposal, design, tasks and spec deltas and a `write-up.html`

#### Scenario: No saved write-up

- **WHEN** the user accepts a plan that has no saved write-up
- **THEN** the plan's files are copied and no write-up HTML is made

#### Scenario: Older plan

- **WHEN** a plan was accepted before this change and is not accepted again
- **THEN** nothing of it is in `~/Planroom/`

### Requirement: Writes never leave a half file

Planroom SHALL write each item so a crash MUST NOT leave a half-written PNG, source or plan copy in `~/Planroom/`.

#### Scenario: Crash during export

- **WHEN** Planroom stops while writing a PNG
- **THEN** `~/Planroom/` holds either the previous complete file or no file, never a partial one
