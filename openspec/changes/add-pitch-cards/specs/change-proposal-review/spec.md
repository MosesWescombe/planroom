# Spec Delta

## MODIFIED Requirements

### Requirement: Submitting requests the change from the agent

Submitting SHALL send the agent the change id, the write-up revision being submitted and whether to validate strictly,
which is on by default. Submitting SHALL also save a readable HTML copy of the write-up, built while the write-up is on screen, with the plan's records, replacing any earlier one. Submitting SHALL unlock and open the Proposal tab, which SHALL show progress as the change's
files appear and as validation runs. Leaving the tab MUST NOT cancel the work.

#### Scenario: Proposing

- **WHEN** the user submits write-up revision 4 for `add-api-rate-limiting`
- **THEN** the Proposal tab opens and ticks off the proposal, design, spec deltas and tasks as each file appears, then
  the validation step

#### Scenario: Write-up copy saved

- **WHEN** the user submits write-up revision 4
- **THEN** a readable HTML copy of that write-up is saved with the plan's records

#### Scenario: Submitted again

- **WHEN** the user requests changes and submits revision 5
- **THEN** the saved HTML copy is replaced by revision 5's

### Requirement: The user accepts or requests changes

"Accept proposal" SHALL be enabled only when the latest validation passed and no comment on the proposal is open.
Accepting SHALL notify the agent, make the session read-only and copy the plan into `~/Planroom/`. The notice SHALL carry `pitchCard` when the user ticked "Also make a pitch card".
"Request changes" SHALL require at least one open comment or a message and SHALL notify the agent. Accepting MUST NOT
start implementation.

#### Scenario: Accept

- **WHEN** validation passed, no proposal comment is open and the user accepts
- **THEN** the agent is notified, the session becomes read-only and the plan is copied into `~/Planroom/`

#### Scenario: Accept with a pitch card

- **WHEN** the user ticks "Also make a pitch card" and accepts
- **THEN** the agent is notified with `pitchCard` set

#### Scenario: Accept blocked by a comment

- **WHEN** a comment on the proposal is open
- **THEN** "Accept proposal" is disabled and says the comment needs resolving
