# Planroom

A live browser planning page for Claude Code. Claude grills you through question cards, turns the answers into a
visual write-up, and proposes the result as a strictly validated OpenSpec change or a Markdown plan.

Claude can also put any series of questions on a simpler page of question cards, in any repo and outside a plan, and
take the answers back as context, and walk you through someone else's pull request before you review it.

One package holds the `planroom` command, the page, three MCP servers with a skill each (`planroom` for planning,
`planroom-ask` for questions, `planroom-review` for reviews) and five subagents.

## Why Planroom

Planning a change in a terminal chat is a wall of text: the agent writes a long plan, you scroll it, then accept it or
write a long reply. Planroom turns that into a working session with Claude, closer to planning at a whiteboard with
another developer than to reviewing a document.

**You stay in the loop.** Claude asks one decision at a time on question cards, each with what it already found in the
code and the option it would pick. You answer, correct its assumptions or comment on any line, and it reacts while you
are still on the page. It shows what it is working on, so you never wonder whether it is stuck.

![A question card with the agent's findings, an option matrix and its recommended answer](docs/screenshots/question.png)

**It explains with pictures.** When a choice turns on a flow or a trade-off, Claude draws it: architecture and sequence
diagrams, option matrices, Gantt charts and risk matrices, among 26 block types. A hard idea lands faster as a diagram
than as three paragraphs.

**It makes you look wide before you go deep.** A plan starts by agreeing the goals and confirming what Claude is
assuming. Then it lays out the different ways to make the change side by side, each with its own diagrams and
trade-offs, and you pick which to investigate before any of them gets detailed. Failure modes, rollout and impact are
asked as explicit decisions, and every assumption that reaches the write-up waits for you to confirm it.

![The directions card: three ways to enforce rate limits, each on its own tab with its diagrams](docs/screenshots/directions.png)

**It is a conversation.** Select any text and ask about it, the way you would lean over to a colleague: "what stops a
single key hammering us?" Claude answers in the thread, with a diagram when that says it better, and edits the plan
when you agree. It feels like pair programming on the design.

![A comment thread: a question about a failure window, answered with a sequence diagram](docs/screenshots/conversation.png)

**It costs fewer tokens and less waiting than having Claude write HTML.** Claude never writes markup. It sends small
typed events, such as a diagram as its nodes and edges, and the page lays them out and draws them. A change updates one
card or block rather than regenerating a page, and your answers come back as short structured events rather than a
page to read again. Less output means less to pay for and less time watching it stream.

The answers become a write-up you review section by section, then a validated OpenSpec change or Markdown plan.

![The write-up: a rollout Gantt chart, a risk matrix and an assumption waiting for confirmation](docs/screenshots/write-up.png)

## Install

Needs Node 24 or newer and Claude Code.

```sh
npm i -g @moses-wescombe/planroom
planroom install
```

`planroom install` links the `planroom`, `planroom-ask` and `planroom-review` skills and the agents into `~/.claude` (or
`$CLAUDE_CONFIG_DIR`) and registers user-scope `planroom`, `planroom-ask` and `planroom-review` MCP servers.
OpenSpec-format plans also need the OpenSpec CLI, pinned in the repo or from `npm i -g @fission-ai/openspec`.

Upgrade with `npm i -g @moses-wescombe/planroom@latest`, then reconnect `planroom`, `planroom-ask` and `planroom-review`
in `/mcp` in any running session. The skills and agents are links into the package, so they upgrade with it. Run `planroom install`
again after switching your default Node version, since it records absolute paths, and once after upgrading from 1.0,
whose skill link points at a folder that has moved and which had no `planroom-ask`.

To turn planning, asking or reviewing off, disable its server in `/mcp` and its skill in `/skills`. Turn off both, or Claude may
reach for tools that are gone, or skip the guidance for the ones that are left.

## Use

In Claude Code, ask it to plan something ("plan adding rate limiting") in any repo: one with an `openspec/` directory
plans an OpenSpec change unless you ask for Markdown, and one without plans in Markdown. Markdown plans go in
`agent-plans/`; in a repo or folder with none, Claude first asks you where they should go, and Planroom remembers your
answer for it on this machine, beside its list of repos. Once
it has more than one question for you mid-task, in any repo, it puts them on a page of question cards instead of in
chat.

Claude polls the page for you: it calls `planroom_wait`, which returns as soon as you act on the page, or after 10
minutes with nothing. Each return is a model turn, so a session left open on an idle page still spends tokens, about
one turn every 10 minutes. Accept the plan or end the session to stop it.

Channels are optional. Launch Claude Code with
`claude --dangerously-load-development-channels server:planroom server:planroom-ask server:planroom-review` and what you do on the page also
reaches Claude while it is busy rather than waiting. Without them, those events wait for
its next poll. Channels are a research preview; on claude.ai Team and Enterprise an Owner must allow them.

**Quiz me.** On a plan's write-up, and anywhere in a review, Quiz me at the foot of the left bar asks Claude for
multiple-choice questions on what you have read so far, to check yourself against it. Each shows whether your pick was
right, why, and a link back to where you read it; More asks for another set. Only what has been on screen in this
browser for two seconds counts as read: a write-up or slide block, a finding, a read-through piece. Planroom refuses a
question about anything else. Your picks stay in this browser.

| Command                               | Does                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------ |
| `planroom open [change-id]`           | Open this repo's plans read-only in the browser, or one plan             |
| `planroom list`                       | List the plans in every repo Planroom has run in                         |
| `planroom install` / `uninstall`      | Wire Planroom into Claude Code, or remove it                             |
| `planroom mcp [--ask\|--review] [--dir <path>]` | An MCP server Claude Code starts, `--ask` for questions, `--review` for reviews; not run by hand |

## Planroom Review

Ask Claude to review a pull request ("review PR 412", or its link) or a local branch ("walk me through feature/retry")
from a checkout of the repo. A branch with an open PR opens that PR's review, unless you ask for the local changes
only. It reads the change from a temporary git worktree at the PR's head, under `.planroom/reviews/<id>/worktree`, so
your working copy is never touched, and removes it when the review ends. Reviewing another PR or branch switches the
open page to it, unless you ask for a separate page.

As the page opens it asks how to review: the overview deck, the line-by-line read-through, both with the deck first, or
agent review only, which skips both and goes straight to the verified findings. It also asks whether agents review the
change too, which agent review only needs. Your choice is kept as the next review's default.

1. **Walkthrough.** Claude builds a deck of 6 to 15 slides in four chapters (Why, How it works, What it might impact,
   Trade-offs) from diagrams, step-throughs, intuitions and pictures it draws as SVG itself. You see its progress while
   it builds, then the deck up to What it might impact at once. Move with the arrow keys, the chapter bar or the
   overview. Your-take cards ask for your prediction, pros and cons, risk ratings or an answer before they show
   Claude's view. What it might impact maps the areas the change might reach: open one to see how, and write your
   questions and concerns under it, or add an area Claude missed. Moving on sends them to Claude, which investigates
   them and writes Trade-offs, answering each of your concerns beside its own.

   ![A walkthrough slide: an intuition with Claude's own picture, beside a prediction card answered before Claude's view shows](docs/screenshots/review-walkthrough.png)

   ![What it might impact: six areas the change reaches around it, one carrying the reviewer's concern](docs/screenshots/review-impact.png)

2. **Read-through.** Every changed line, one concept to a page in the order a reader needs, then the test pages, then
   a Housekeeping page for lock, generated and binary files and changes to spacing only. The server will not open it
   until every added and removed line is on a page. Each page opens with a plain summary, then each piece of code as
   it is now (changed line numbers marked, what a line was in a popover, a marker where lines were removed) or as a
   diff (old and new line numbers, the changed words marked); Wrap wraps long lines in every code window. A repeated
   edit shows one example and a line for each other place, flagging any that differs; moved code shows once, from
   where to where. Tests show as a title, pseudo code or the real code. Click a name to see everywhere it appears in
   the reviewed commit. Tick what you have read, or let a piece tick itself after 10 seconds on screen once you have
   reached its end; the side list shows how far you are on each page, and By file lists the pages each file is on.
   Click a line number (Shift-click another for a range) or drag across code to comment, or to ask Claude about it;
   its answer can add code to the page, marked as asked. Show 10 more lines adds the file around a piece, the left and
   right arrows turn the page, and a later round shows your earlier comments under their lines with how each stands.
   Walk me through the code asks Claude for a code walk of a page: its code followed step by step in the order it runs,
   through the functions it calls, each step in plain words and pseudo code with the real code a switch away and a
   button to ask about it. Claude puts one up unasked where the flow is the point.
   Pages appear as they are written, so you start on the first while the rest are on their way.

3. **Review.** Reviewer subagents, then a verify pass that drops what it cannot confirm. Claude starts none until you
   start the review from the page as it opens, choosing the strength (none, one reviewer that checks itself, one
   reviewer and a verifier, or one per dimension and a verifier) and the agents' model and effort. None is the default
   with the read-through. The findings stay hidden until you finish the walkthrough or skip to them, and with the
   read-through alone they show at once, under their lines on its pages too. Agree, reword or reject each one, a reason for a rejection optional, or argue in its thread first. J and K move between them and A, W and R react; chips filter them. They
   show as cards, beside their lines in the diff, as pins on the deck's diagrams, as charts, a file heat map and a risk
   matrix. A missing test the suite should keep is a finding; a check worth doing once by hand, such as how a screen
   looks or a run against real data, goes on one "Manual tests" card, which posts on the pull request as a whole.

   ![The Review tab: eight verified findings, all reacted to, by severity, kind, likelihood and impact, and by file](docs/screenshots/review-findings.png)

4. **Comments.** Every comment as Bitbucket or Azure DevOps will show it. Text Claude drafted ends with "- Claude"
   until more than half of it is your own words. One on a repeated edit's example lists the other places, unless you
   ticked "only here". On Bitbucket, a comment on several lines goes on the last of them, opening with "Lines 12-18";
   one on a line Bitbucket's diff does not show goes on the file, quoting the line. Post creates them as Bitbucket
   drafts, the summary last, with a task on each you toggle; you finish the review in Bitbucket. Azure DevOps has
   neither drafts nor tasks: each comment is an active thread on its lines, whatever lines they are, published at once,
   the summary last, so Post asks first. Post checks the PR has not moved under your comments first, and a retry sends only what failed. A local branch copies the comments as Markdown instead and makes no network call,
   until you switch it to the branch's pull request ("Post to a pull request", by its link or number, or blank for the
   open PR from the branch). Its comments then follow their lines across to the PR's diff when posted; one whose lines
   are gone posts on its file, or on the PR, quoting the code it was written on. Asking for the review again, by the PR
   or the branch, reopens it.
   Hand to agent, for a PR or a branch, writes the comments to `.planroom/reviews/<id>/handoff-round-<n>.md` and copies
   a one-line prompt to paste into any Claude session, which then makes the changes in your own checkout.

   ![The Comments tab: each agreed finding as Bitbucket will show it, signed "- Claude", with its task toggle](docs/screenshots/review-comments.png)

When the author pushes and you ask for the review again, a new round covers only what changed, labels your earlier
comments addressed, partly, not addressed or outdated, shows the author's replies, and drafts follow-ups. Earlier rounds
stay readable.

**Which host.** The checkout's `origin` remote says where its pull requests are: `dev.azure.com` or `visualstudio.com`
for Azure DevOps, anything else for Bitbucket Cloud. A PR link must be of that repo.

**Bitbucket access.** Set `BITBUCKET_API_TOKEN` to a Bitbucket Cloud API token (Atlassian account settings, Security,
API tokens) with the scopes `read:pullrequest:bitbucket` and `write:pullrequest:bitbucket`, and `read:repository:bitbucket`
if reading the PR is refused, in the environment Claude Code starts in. It signs in with your `git config user.email`,
which must be the token's Atlassian account. Only the Planroom server reads them: they never reach the page, Claude, a log or a file. Without
them a public PR still opens, and Post stays off saying what to set.

**Azure DevOps access.** Sign in with the Azure CLI (`az login`), or set `AZURE_DEVOPS_EXT_PAT` to a personal access
token with the Code (Read & write) scope in the environment Claude Code starts in; the token wins when both are there.
The server asks the Azure CLI for a fresh token before each one expires. Like Bitbucket's, they stay on the server, and
without them Post stays off saying what to do.

**Preferences.** Settings has a Review section: which your-take cards Claude uses and how many, how to review and the
reviewer agents each review offers to start, which views of the findings show, and the read-through's code view (Auto,
as it is now or as a diff), how tests show and auto-tick. They are saved for every review in
`$XDG_CONFIG_HOME/planroom/review.json` (by default `~/.config/planroom/review.json`).

Export saves the walkthrough as a PDF, one slide to a page, or as one HTML file with the pictures inlined. The
read-through has no export yet.

## Develop

```sh
pnpm install
pnpm build
npm link             # the global `planroom` now runs this checkout
planroom install     # links ~/.claude at this checkout's skills/ and agents/
```

Rebuild, then reconnect `planroom`, `planroom-ask` and `planroom-review` in `/mcp` to pick up changes. See `AGENTS.md` for the rules and checks.

## Release

Bump `version` in `package.json`, commit, and push a matching `v<version>` tag. CI checks, builds and publishes it.
