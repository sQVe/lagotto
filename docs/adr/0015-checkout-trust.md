# ADR 0015: Trust the selected checkout as Git does

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Lagotto runs `git` with the user's permissions against the checkout they select. That checkout's
configuration can name helpers that Git runs while it reads the worktree, such as a filesystem
monitor or a clean filter. Turning off external diff drivers and text conversion does not turn these
off.

## Decision

Give the selected checkout the trust the user gives it when they run `git diff` there. Leave Git's
`safe.directory` ownership check in charge of refusing repositories owned by someone else, and add
no trust check of Lagotto's own.

## Consequences

Reviewing a checkout carries the same risk as running Git in it, so a hostile checkout can run code
as the user. Repositories that depend on filters, such as Git LFS, produce the same patches in
Lagotto as on the command line.

## Alternatives considered

Overriding the helpers on each call, for example with `core.fsmonitor=false` and empty filters,
would change the patches of filtered repositories. It would also stay incomplete as Git adds new
helpers.

A trust prompt or an allowlist would ask about checkouts the user already trusts with Git, while
Git's ownership check already covers the case where the checkout belongs to someone else.

Running Git in a sandbox would need different tools on Linux and macOS and would block helpers that
legitimate repositories rely on.
