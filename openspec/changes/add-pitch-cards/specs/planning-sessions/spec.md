# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: A session has a kind and review is a third kind`
- TO: `### Requirement: A session has a kind of plan, ask, review or pitch`

## MODIFIED Requirements

### Requirement: A session has a kind of plan, ask, review or pitch

Every session SHALL have a kind of plan, ask, review or pitch, fixed at creation. Events and block types that belong to one kind MUST be refused in the others. Sessions persisted before `pitch` existed MUST load and behave as before.

#### Scenario: Review kind

- **WHEN** the agent opens a review for PR 412
- **THEN** the session's kind is review and review events are accepted

#### Scenario: Pitch kind

- **WHEN** the agent opens a pitch card for "split app.css"
- **THEN** the session's kind is pitch and pitch events are accepted

#### Scenario: Review event in a plan

- **WHEN** a review-only event such as `deck.publish` is sent to a planning session
- **THEN** it is refused naming the event and the session kind

#### Scenario: Pitch event in a plan

- **WHEN** a pitch-only event is sent to a planning session
- **THEN** it is refused naming the event and the session kind

#### Scenario: Existing sessions

- **WHEN** a plan, an ask and a review session saved before this change are opened
- **THEN** all load with every question, block and answer intact and behave as before
