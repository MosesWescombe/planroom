# Spec Delta

## Purpose

Defines the `planroom-annotate` session: how the author of a PR opens it on a branch or an open PR, how the agent finds the ticket and shows its scope, and how the session keeps the agent's records apart from the page's.

## ADDED Requirements

### Requirement: Annotate has its own server, skill and session kind

Planroom SHALL offer annotation through its own `planroom-annotate` MCP server and skill, so the user can turn it off without turning off plan, ask, review or pitch. The server SHALL offer `planroom_annotate` to open an annotation, and the shared emit, wait and state tools, and no plan-only tools. A session opened this way SHALL have the kind `annotate`, fixed at creation. Events and block types that belong to another kind MUST be refused in an annotate session, and annotate events MUST be refused in the other kinds. Sessions saved before `annotate` existed MUST load and behave as before. The skill SHALL say that the author of the PR runs annotate, after the code is done and before reviewers start reading.

#### Scenario: Annotate tools

- **WHEN** Claude Code starts the `planroom-annotate` server
- **THEN** it offers `planroom_annotate` and the shared emit, wait and state tools and no plan-only tools

#### Scenario: Turned off

- **WHEN** the user turns `planroom-annotate` off in `/mcp`
- **THEN** plan, ask, review and pitch keep working and the agent cannot open an annotation

#### Scenario: Annotate kind

- **WHEN** the agent opens an annotation for PR 412
- **THEN** the session's kind is annotate and annotate events are accepted

#### Scenario: Annotate event in a review

- **WHEN** an annotate-only event such as a snapshot request is sent to a review session
- **THEN** it is refused naming the event and the session kind

#### Scenario: Review event in an annotation

- **WHEN** a review-only event such as `deck.publish` is sent to an annotate session
- **THEN** it is refused naming the event and the session kind

#### Scenario: Existing sessions

- **WHEN** a plan, an ask, a review and a pitch session saved before this change are opened
- **THEN** all load with their records intact and behave as before

#### Scenario: Author runs it

- **WHEN** the agent reads the `planroom-annotate` skill
- **THEN** the skill says the PR's author runs annotate, and that a reviewer uses `planroom-review` instead

### Requirement: An annotation opens on a branch or an open PR

The `planroom_annotate` tool SHALL accept a `target` that is a Bitbucket Cloud or Azure DevOps PR link, a bare PR number or a branch name, resolved by the same rules and with the same host choice as a review's target. It SHALL accept `local` to annotate a branch against its merge base with the default branch, and `newPage` to open a new page. A branch with an open PR SHALL open that PR's annotation. The call SHALL return the page URL, the PR summary and the preferences. An annotation SHALL be stored at `.planroom/annotations/<id>/`, where the id is `pr-<number>` or `branch-<name>`, SHALL stay out of version control and SHALL NOT need an `openspec/` folder.

#### Scenario: PR link

- **WHEN** the agent opens an annotation for `https://bitbucket.org/acme/api/pull-requests/412`
- **THEN** the server fetches that PR's metadata and the page opens as `pr-412`

#### Scenario: Branch with an open PR

- **WHEN** the agent opens an annotation for `feature/retry-policy` while PR 412 is open from it
- **THEN** the annotation is `pr-412`, the same one that opening `412` opens

#### Scenario: Branch with no PR

- **WHEN** the agent opens an annotation for `feature/retry-policy` and no PR is open from it
- **THEN** the annotation is `branch-feature-retry-policy`, against the branch's merge base with the default branch, and the server makes no network call

#### Scenario: Repo without OpenSpec

- **WHEN** an annotation opens in a repo that has no `openspec/` folder
- **THEN** it opens normally and `git status` does not list `.planroom/annotations/`

#### Scenario: Another target

- **WHEN** the agent opens an annotation for PR 413 while PR 412's page is open in a browser tab
- **THEN** PR 413 takes over that page, as any other session does, unless the agent asked for a new page

### Requirement: An annotation resumes until it is posted

Running annotate again on the same PR or branch SHALL restore the session as last persisted, with its scope, comments, opinions, marks and snapshots. After Post has run, the session SHALL be read-only. A second round after review feedback MUST NOT be part of this behaviour.

#### Scenario: Resume

- **WHEN** an annotation with a scope card, five comments and two drops is opened again from a new Claude Code session
- **THEN** the scope, the five comments and the two drops are restored

#### Scenario: After Post

- **WHEN** the author opens an annotation that has been posted
- **THEN** the page shows it read-only and offers no Post and no Drop

### Requirement: A branch with no PR can switch to its PR

While an annotation is of a branch with no PR, the comments SHALL wait on the page. When a PR from that branch is open, the page SHALL offer to switch to it, as Review does, and Post SHALL then work. The comments SHALL be kept across the switch.

#### Scenario: PR opened later

- **WHEN** the author opens a PR from the branch while its annotation is open and presses the switch
- **THEN** the annotation becomes that PR's, with its comments intact, and Post is available

### Requirement: The ticket sets the scope

The agent SHALL take the ticket key from the branch name, the PR title or the PR description, and SHALL read the ticket with its own Jira or Azure DevOps tools. The Planroom server MUST NOT call a ticket system. With no ticket found, or no tool that can read it, the page SHALL ask the author to paste the ticket link or write the scope. The agent SHALL judge what is out of scope only against the scope shown on the page.

#### Scenario: Key in the branch name

- **WHEN** the branch is `feature/ABC-123-retry-policy` and the agent can read tickets
- **THEN** the agent reads ABC-123 and sets the scope from it

#### Scenario: No ticket found

- **WHEN** no ticket key appears in the branch, the PR title or the PR description
- **THEN** the scope card asks the author to paste the ticket link or write the scope, and no change is judged out of scope until it is set

#### Scenario: Server makes no ticket call

- **WHEN** the scope is set from a ticket
- **THEN** the Planroom server has made no request to a ticket system

### Requirement: The scope card is shown and the author can correct it

The page SHALL show a scope card at the top with the ticket link, its title and a few bullets of what is in scope, before the agent judges any change against it. The author SHALL be able to edit the bullets. An edit SHALL go back to the agent, which SHALL add out-of-scope comments that now apply and withdraw ones that no longer do. A comment the author already kept or reworded MUST NOT be changed by a scope edit and SHALL be flagged for the author instead.

#### Scenario: Scope shown first

- **WHEN** the agent sets the scope from ticket ABC-123
- **THEN** the page shows a scope card with the ticket link, its title and the in-scope bullets

#### Scenario: Scope edited

- **WHEN** the author adds "retry limits for the sync job" to the in-scope bullets
- **THEN** the agent withdraws the out-of-scope comments that this now covers and adds none for it

#### Scenario: Kept comment is not overwritten

- **WHEN** the author edits the scope and a comment they reworded is no longer out of scope
- **THEN** the comment keeps the author's words and is flagged for the author to review

### Requirement: The agent's records and the page's records are kept apart

The agent SHALL write the annotations: each one's kind, anchor, text, optional move source, optional opinion, snapshot, flag and withdrawn state. The page SHALL write the marks: keep, reword with text or drop, and the author's own comments. Neither side MUST write the other's records, so a mark survives the agent re-drafting or withdrawing its annotation.

#### Scenario: Re-draft keeps the mark

- **WHEN** the author rewords a comment and the agent later re-drafts that annotation after a rework
- **THEN** the author's reword is still stored as a mark and the new draft sits beside it

#### Scenario: Withdrawn annotation

- **WHEN** the agent withdraws an annotation the author dropped
- **THEN** the drop mark stays in the page's records and nothing is posted for it
