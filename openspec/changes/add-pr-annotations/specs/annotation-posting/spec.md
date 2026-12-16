# Spec Delta

## Purpose

Defines how an annotation reaches the PR: what Post sends, the check that the PR has the last snapshot's code, Commit and push, live comments with no summary, placement, retry safety and the copy for a branch with no PR.

## ADDED Requirements

### Requirement: Only kept comments and the author's own go to the PR

Nothing SHALL leave the machine until the author presses Post. Post SHALL send only the comments the author kept or reworded and the comments the author wrote. Dropped comments, withdrawn comments and the agent's opinions MUST NOT be sent. Apart from reads for the PR, no other data SHALL be sent to the host.

#### Scenario: Nothing before Post

- **WHEN** an annotation has ten comments and the author has not pressed Post
- **THEN** no request to the PR's host has created anything

#### Scenario: Only what was kept

- **WHEN** the author posts with six kept comments, one own comment, two dropped comments and three opinions
- **THEN** seven comments are created and nothing else is sent

### Requirement: Post waits until the PR has the last snapshot's code

Before creating anything, Post SHALL fetch the PR's head and compare the code of the last snapshot with the code of the PR head. While they differ, the page SHALL say "Not pushed yet" and Post SHALL be blocked. When the code matches, every comment SHALL land where the page shows it. Where the PR head has moved on from the snapshot, the page SHALL list the comments on lines changed since, and the author SHALL choose to re-anchor, drop or post anyway for each, as in Review, and nothing SHALL be created until the author chooses.

#### Scenario: Not pushed yet

- **WHEN** the agent has reworked the code and the PR still has the earlier code
- **THEN** the page shows "Not pushed yet" and Post is blocked

#### Scenario: Matches

- **WHEN** the author pushes and the PR head's code equals the last snapshot's
- **THEN** Post is available and proceeds with no prompt

#### Scenario: Head moved on

- **WHEN** the PR head has a change to lines 40 to 44 of `src/retry.ts` that the last snapshot lacks and a comment sits there
- **THEN** Post stops and offers re-anchor, drop or post anyway for that comment, and creates nothing until the author chooses

### Requirement: Commit and push is the author's ask

While the page says "Not pushed yet", it SHALL offer Commit and push. Pressing it SHALL ask the agent to commit the reworks as one commit and push. The author MAY instead commit and push themselves. The agent MUST NOT commit or push in an annotate session except when the author presses Commit and push.

#### Scenario: Commit and push

- **WHEN** the author presses Commit and push
- **THEN** the agent commits the reworks as one commit, pushes, and the page stops saying "Not pushed yet" once the PR has the code

#### Scenario: Author pushes

- **WHEN** the author commits and pushes the same code themselves
- **THEN** the page stops saying "Not pushed yet" with no help from the agent

#### Scenario: Never unasked

- **WHEN** a rework is whole and the author has not pressed Commit and push
- **THEN** the agent makes no commit and no push

### Requirement: Comments go up live and resolved, with no summary and no tasks

Post SHALL create each comment live: on Bitbucket as a published comment, not a draft, and on Azure DevOps as a thread. Post SHALL resolve each comment as soon as it is created, so reviewers read it as a note and not as an open question: on Bitbucket by resolving the comment, and on Azure DevOps by setting its thread to resolved (`fixed`). Post MUST NOT create a summary comment, an overview comment or a task. The page SHALL say that the comments post resolved, that live comments notify the PR's reviewers one by one, and that annotating a draft PR or before adding reviewers keeps their inbox quiet. Before posting, the Post bar SHALL say when the agent is still writing comments and how many kept comments the author has not opened yet. Neither SHALL block Post or add a confirm prompt.

#### Scenario: Bitbucket live and resolved

- **WHEN** the author posts three comments to a Bitbucket PR
- **THEN** three published comments are created, none is a pending draft, and each is resolved

#### Scenario: Azure DevOps live and resolved

- **WHEN** the author posts three comments to an Azure DevOps PR
- **THEN** three threads are created and each is set to resolved

#### Scenario: No summary

- **WHEN** the author posts
- **THEN** no comment on the PR as a whole is created and no task is created

#### Scenario: Before posting

- **WHEN** the agent is still working, or the author has not opened two of the kept comments yet
- **THEN** the Post bar says "The agent is still writing comments" or "2 comments not opened yet", and Post still posts without asking again

### Requirement: Placement and bodies follow Review's rules

The server SHALL place each comment by the same rules as Review's comments, and SHALL send the body the page showed, byte for byte. On Bitbucket, a range SHALL go on its last line and open with "Lines 12-18", and a line the diff does not show SHALL become a comment on the file. On Azure DevOps, a comment SHALL sit on its own lines. The credentials SHALL be Review's, SHALL stay on the server, and Post SHALL be disabled with instructions while they are missing.

#### Scenario: Range on Bitbucket

- **WHEN** a comment covers lines 12 to 18 of `src/send.ts` on a Bitbucket PR
- **THEN** it is posted on line 18 and its text opens with "Lines 12-18"

#### Scenario: Line off the diff

- **WHEN** a comment is on a line Bitbucket's diff does not show
- **THEN** it is posted as a comment on the file, quoting the line number and its code

#### Scenario: Byte for byte

- **WHEN** a comment is posted
- **THEN** its body sent to the host equals the body the card showed

#### Scenario: Missing token

- **WHEN** `BITBUCKET_API_TOKEN` is not set
- **THEN** Post is disabled and the page says how to set it, and the token appears in no page response, tool result, log or file

### Requirement: Posting never double-posts

Each comment SHALL record its id on the host as soon as it is created, and again once it is resolved. A partial failure SHALL list the comments that failed, and a retry SHALL send only those. A comment created but not resolved SHALL count as failed, and a retry SHALL only resolve it. A comment the host says is resolved already SHALL count as resolved.

#### Scenario: Partial failure

- **WHEN** seven comments are posted and the fifth fails with a rate limit
- **THEN** the page shows "posted 6 of 7" and lists the failed comment

#### Scenario: Retry

- **WHEN** the author retries after that failure
- **THEN** only the failed comment is sent and no earlier comment is duplicated

#### Scenario: Posted but not resolved

- **WHEN** a comment is created but the host refuses to resolve it
- **THEN** the card shows "Posted, but not resolved", and a retry resolves it without creating it again

### Requirement: A branch with no PR copies the comments instead of posting

An annotation of a branch with no PR SHALL offer Copy as Markdown in place of Post, and SHALL make no network call to do so. The comments SHALL stay on the page until a PR is open.

#### Scenario: Copy

- **WHEN** the author presses Copy as Markdown on a branch annotation
- **THEN** the kept comments and the author's own are on the clipboard as Markdown, each with its file and lines, and no request is made to a PR host

### Requirement: Sharing code with Review leaves Review unchanged

Annotate SHALL use the same comment placement and posting code as Review. Review's comment bodies, placement, posting order, head check, retry behaviour and tests MUST stay as they are.

#### Scenario: Review comments

- **WHEN** a review's comments are previewed and posted after annotate shares their code
- **THEN** each body, placement and order equals what it was before the change, including the sign-off and the summary last

#### Scenario: Review head check

- **WHEN** a review's PR head has moved since the reviewed commit
- **THEN** Post compares commits and offers re-anchor, drop or post anyway, as before
