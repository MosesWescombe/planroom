---
name: planroom-pitch
description: Make a pitch card - one PNG that pitches one change (a feature request, a refactor, a tooling or process change) so a senior can decide fast whether it is worth looking into - drafted with the user on Planroom's live page, or straight to the clipboard. Use when the user says "pitch this", "make a pitch card for X", "quick pitch", or asks for a picture to paste into a ticket; when a Planroom plan or ask closes with pitchCard set; and to offer one when you spot an idea worth pitching. Never make a card without the user's yes.
---

# Planroom Pitch

A pitch card is one picture that pitches one change, for the user to paste into a ticket. A senior reads it in
seconds and answers one question: is this worth looking into? Planroom Pitch is the `planroom-pitch` MCP server, which
`planroom install` registers beside this skill. It drafts the card on a live page on `127.0.0.1`: the user drops pins
on the card to comment, compares layouts, and copies or downloads it. Either export also files the card in
`~/Planroom/`, beside its source, so it can be reopened and changed later.

## When to make one

- **Asked.** The user says "pitch this" or "make a pitch card for splitting app.css": draft the card without asking
  again.
- **Spotted.** While doing other work you find an idea worth pitching, such as a refactor you notice while fixing a
  bug: offer a card in one line, and make nothing until the user says yes.
- **From a plan or an ask.** A Planroom plan's `proposal.accept` or an ask's `ask.done` arrives with
  `pitchCard: true`: the user ticked "Also make a pitch card". Draft a card that sums up what the plan or ask
  settled, and pass `from` (below).

If the `planroom-pitch` tools are missing, the user turned the server off in `/mcp` or never installed it. Say so and
make no card. If they ask how to get it, `planroom install` (after `npm i -g @moses-wescombe/planroom` if the command
is missing), then reconnecting `planroom-pitch` in `/mcp`, sets it up.

## Write the card

Read [the card blocks](references/card-blocks.md) before writing a card: it has the frame, every block's shape and
limits, the layout table and a whole example.

- **One decision.** The card asks for one thing, named in its `ask`: a spike, a yes or no, a choice, or an `fyi`.
  Everything else on the card serves that ask.
- **Plain words for a senior in a hurry.** The `title` says the change, the `pitch` says why it matters in a sentence
  or two, and the blocks carry the evidence. Use everyday words and real numbers. Leave out file names and code unless
  the change is about them.
- **Pick the layout that makes the case fastest**, from the table in the card blocks. `brief` is the default. Use
  `beforeAfter` when the change is to how people work, `scorecard` when the question is value against cost, and
  `banner` for a heads-up. The kind of change never picks the layout.
- **On the page, write for every layout.** Every layout shows blocks from the card's one list, so one card can fill
  all four and the user can switch freely. Write two to four blocks, one of them a `beforeAfter`, and one `evidence`
  number. Put the two strongest blocks first: the scorecard shows only those, and the before and after shows its
  `beforeAfter` block and the first other one. Leave a layout unfilled only when the change has nothing honest for it,
  such as no before and after for a brand-new feature. The quick path needs only its own layout.
- **Stay within the limits.** A card over a limit, or one missing what its own layout needs, is refused with the field
  and the limit named. Shorten the text or add the part, and send the card again. Nothing is ever cut off.
- **Check your facts.** A number on the card is a claim a senior will act on. Read the code or the source first, and
  hand a fact that takes more than a couple of reads to the `planroom-researcher` subagent.

## Start

1. Call `planroom_pitch({ pitchId, card })`. `pitchId` is kebab-case and names the change (`split-app-css`). Send the
   whole card. Print the returned `url` for the user every time, even when a browser opened. Another pitch than the
   open one takes over the open page at the same URL; pass `newPage: true` only when the user wants it on a separate
   page. Keep `cursor`: it is your `after` for the first `planroom_wait`. `layouts` says which layouts the card fits.
2. For a card from a plan or an ask, pass `from: { kind: "plan", id: "<change-id>" }` or
   `from: { kind: "ask", id: "<ask-id>" }`, and use the change or ask id as the `pitchId`.
3. A running server keeps the code it started with, so after a reinstall its tools can lack what this skill documents.
   You cannot restart it yourself: ask the user to reconnect `planroom-pitch` in `/mcp`, then call `planroom_pitch`
   again. It resumes from disk under a new URL, so print it.
4. On `resumed: true`, call `planroom_state`: it returns the `card` as it stands, its `version`, the `layouts` it fits
   and the pins' threads. Do the same after a compaction. On `ended: true`, the user ended this pitch and you have not
   had the `session.end` yet: `planroom_wait` from `cursor` for it first.

## The quick path

When the user says "quick pitch" or asks only for the picture, call `planroom_pitch({ pitchId, card, quick: true })`.
There is no page. Planroom draws the PNG, files it and its source in `~/Planroom/`, and copies it to the clipboard. It
returns `file`, the PNG's path.

- Read the PNG at `file` to check the card, then give the user the path.
- On `copied: true`, the card is on the clipboard: tell the user to paste it into the ticket.
- On `copied: false`, the clipboard could not be filled (`problem` says why, such as Linux with neither `xclip` nor
  `wl-copy`). Planroom opened the PNG in the browser instead. Say so and give the path.

Quick-pitching the same `pitchId` again replaces the filed card.

## The loop

<!-- Generated by `pnpm generate:blocks-doc` from src/shared/loopDoc.ts. Do not edit by hand. -->

Every turn is: emit what changed with `planroom_emit`, then `planroom_wait({ after })` for the user's next events.

- Handle events strictly in `seq` order and remember the highest `seq` you handled. Pass it as `after`.
- A wait that times out returns `{ events: [], timedOut: true }`: wait again. When `more` is true, wait again at once.
  Leave `timeoutSec` unset: every early return is a whole turn spent on nothing.
- When this session was launched with channels (`claude --dangerously-load-development-channels server:planroom-pitch`),
  events that arrive while you are not waiting are pushed to you as `<channel source="planroom-pitch" seq="…" kind="…">`
  messages. They are the same events `planroom_wait` returns: skip any `seq` you already handled, then carry on from the
  highest one.
- Batch related events in one `planroom_emit`. A malformed batch applies nothing and lists every problem by path: fix it
  and send it again.
- A block whose config fails is still stored, shown as an error card and listed in `blockProblems`. Fix it in place,
  never by sending a second one: re-send a reply's blocks with `comment.edit { messageId, blocks }`, the message id the
  problem names (`C-1.2 blocks[0]`). `comment.edit` also rewrites a reply's `text`; `comment.reply` returns the new
  message's id as its `ref`.
- Before work the page cannot see, like reading the code, say so with `doing`, words that follow "Agent":
  `planroom_emit({ events: [], doing: "counting the rules in app.css" })`. Send it in the same message as the first tool
  call of that work, or add it to a batch you are sending anyway: an emit made on its own costs a whole turn. It shows
  until your next `planroom_wait`.

<!-- End of generated loop rules. -->

Also, in a pitch:

- A pitch takes three events: `card.upsert` with the whole card, `comment.reply` and `comment.edit`. Send a changed
  card and the reply that explains it in one batch. Every other event is refused.
- Keep the card's current `layout` when you send it again: the user may have picked another one on the page.

## Handling events

| Event                           | Do                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `comment.create` with a `pin`   | A pin on the card. `pin` is its number, `anchor.pin` the spot as fractions of the card's width and height, and `part` the part under it ("the ask", "block 2 (stats)"), when Planroom could tell. Its last attachment is the card picture the user pinned: Read it at its `path`. Change the card with `card.upsert` when the comment asks for it, and answer with `comment.reply` on its `threadId`. |
| `thread.reply`, `message.send`  | Reply with `comment.reply`. `attachments` holds what the user pasted: Read each image at its `path`.                                                                                                                                                                                                                                                                                                       |
| `thread.edit`, `thread.delete` | The user rewrote their message `messageId` (its new words are in `text`) or took it back before you replied. Answer the message as it is now, or drop the reply you were writing; `thread: true` means the whole thread is gone. |
| `layout.fill`                   | The user wants the card in `layout`, which it cannot fill: `needs` says what is missing, such as one evidence number. Write that part, keeping every block the card has, and send the card in that layout with `card.upsert`. If the part does not exist for this change, tell the user in chat and leave the card as it is. |
| `layout.pick`                   | The user switched the card to `layout`. Nothing to do: keep that layout in your next `card.upsert`.                                                                                                                                                                                                                                                                                                       |
| `card.export`                   | The user copied or downloaded the card. `file` is where it is filed in `~/Planroom/`, or `fileError` says why it could not be. Nothing to do: the pitch stays open, and a later export replaces the file.                                                                                                                                                                                                  |
| `session.end`                   | The user ended the pitch. See [Done](#done).                                                                                                                                                                                                                                                                                                                                                               |

`layout.pick` and `card.export` never end a wait on their own: they arrive with the next event, or when the wait times
out.

## Done

The pitch stays open after an export, so the user can change the card and export again. It ends only when the user
ends it on the page, and `planroom_wait` returns `session.end`. The pitch is read-only and its page closes: tell the
user where the card is filed, if they exported it, and stop.

## Reopen a card

- Call `planroom_pitch` with the same `pitchId` in the same repo to reopen a pitch with its comments. A `card` sent with
  it replaces the card it had.
- Call `planroom_pitch({ saved: "<name>" })` to reopen a card filed in `~/Planroom/`, by its name there, such as
  `2026-12-14 planroom split-app-css`. It opens from the saved source. In the repo it came from, its comments come back
  too, and exporting it again replaces the same file.
