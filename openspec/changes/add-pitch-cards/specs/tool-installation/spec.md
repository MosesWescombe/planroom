# Spec Delta

## MODIFIED Requirements

### Requirement: Install registers one MCP server per tool

`planroom install` SHALL register one user-scope MCP server for each tool: `planroom` for planning, `planroom-ask` for asks, `planroom-review` for reviews and `planroom-pitch` for pitch cards. The review server SHALL run as `planroom mcp --review` and offer `planroom_review({ target, title? })` beside the shared emit, wait and state tools. The pitch server SHALL run as `planroom mcp --pitch` and offer `planroom_pitch` beside the shared emit, wait and state tools.

#### Scenario: Three servers

- **WHEN** the user runs `planroom install`
- **THEN** user-scope MCP servers `planroom`, `planroom-ask` and `planroom-review` are registered

#### Scenario: Pitch server

- **WHEN** the user runs `planroom install`
- **THEN** a fourth user-scope MCP server, `planroom-pitch`, is registered beside them

#### Scenario: Review tools

- **WHEN** Claude Code starts the `planroom-review` server
- **THEN** it offers `planroom_review` and the shared emit, wait and state tools and no plan-only tools

#### Scenario: Pitch tools

- **WHEN** Claude Code starts the `planroom-pitch` server
- **THEN** it offers `planroom_pitch` and the shared emit, wait and state tools and no plan-only tools

### Requirement: Install links each tool's skill and agents

`planroom install` SHALL link the `planroom`, `planroom-ask`, `planroom-review` and `planroom-pitch` skills and the planning, review, illustration and page-writing subagents (`planroom-researcher`, `planroom-proposer`, `planroom-reviewer`, `planroom-illustrator` and `planroom-page-writer`) into the Claude config directory.

#### Scenario: Review skill and agents linked

- **WHEN** the user runs `planroom install`
- **THEN** `planroom-review` appears among the skills and `planroom-reviewer`, `planroom-illustrator` and `planroom-page-writer` among the agents

#### Scenario: Pitch skill linked

- **WHEN** the user runs `planroom install`
- **THEN** `planroom-pitch` appears among the skills

### Requirement: Uninstall removes what install added

`planroom uninstall` SHALL remove the servers, skills and agents that install added, including the review and pitch ones, and leave anything else in the Claude config directory alone. It MUST NOT remove `~/Planroom/`.

#### Scenario: Uninstall

- **WHEN** the user runs `planroom uninstall`
- **THEN** `planroom-review` and `planroom-pitch` and their skills and agents are gone and unrelated skills are untouched

#### Scenario: Library kept

- **WHEN** the user runs `planroom uninstall`
- **THEN** the cards and plan copies in `~/Planroom/` are still there
