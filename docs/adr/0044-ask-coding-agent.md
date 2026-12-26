# ADR 0044: Ask the reader's coding agent and check its answer in code

**Date**: 2026-12-26\
**Status**: Accepted

## Context

An agent can say which files to read first and why. The branch under review can hold instructions,
hooks and settings for that agent, and text that tries to steer it. An agent can also make things
up, and a reader who has to check each word gains nothing.

## Decision

Start the Claude Code that the reader installed with one question and the diff from the snapshot of
[ADR 0014](./0014-review-snapshot.md). Start it in an empty folder and let it only read files in the
checkout, so that it loads no instructions, hooks, settings or servers from there. Find the program
like the editor of [ADR 0035](./0035-editor-command.md), never inside the repository. Ask it first
which account it uses, and go on only with a plan, because of
[ADR 0007](./0007-agent-subscriptions.md). Start it only when the reader asks, and stop it when they
do, when the window closes or after a few minutes.

Ask for facts with a quoted line, never for an opinion about risk or importance. Let code look up
each quote: in the changed lines of the file, and in the other file when the reason is about one.
Compare with the review as it was opened, because the agent reads working files that can be newer.
Leave out a file whose quotes are not there, and keep the rest of the answer. Work out line numbers
from the quotes instead of taking them from the agent.

## Consequences

Whatever the branch says, it can at worst change which files are suggested and what the reasons say.
Every quote that the reader sees is in the code. A reason can still draw the wrong conclusion from a
real line, so show the line with it. A file without a dot in its name can be named without a quote.

Lagotto depends on flags and messages of Claude Code, which can change. Another agent needs its own
way to be kept from writing. A diff that is too large to send is only named, and the agent has to
read that file itself.

## Alternatives considered

Giving the agent only the diff is a few seconds faster, but its reasons then repeat what the diff
shows. Who uses the changed code is what the reader cannot see there.

Suggesting the code files with the most changed lines needs no agent and picks many of the same
files, but gives no reasons and no order.

Showing the answer unchecked is simpler, but one made-up line makes the reader doubt all of them.
Dropping the whole answer for one wrong quote would often leave nothing.
