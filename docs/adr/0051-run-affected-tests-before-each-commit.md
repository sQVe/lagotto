# ADR 0051: Run only affected tests before each commit

**Date**: 2026-12-28\
**Status**: Accepted

## Context

Agents work here under several harnesses. A check that lives in one harness does not run for the
others, so the local check belongs in a Git hook. Running every test in that hook makes even a
documents-only commit wait. When several agents commit at once, the full runs overload the machine
and tests fail on their time limit instead of on a fault. CI runs the full check on each PR, and
`main` requires it to pass.

## Decision

Git pre-commit and pre-merge-commit hooks check a temporary copy of the staged files. They run the
static checks, then only the tests the staged changes affect. Vitest's `--changed` finds those
through imports.

A test that reads a file or starts a program instead of importing it declares that file with
`import.meta.glob`, beside the code that uses it, so Vitest treats it as an import.

The merge hook matches because a merge can break code that passed on both sides. It compares the
result with the current branch, so it tests what the merge brings in.

Agents still run the full check before they finish a change.

## Consequences

A documents-only commit runs no tests. Unstaged edits and ignored files still cannot hide a broken
commit. A commit can miss a failure when a test reads a file it does not declare, or when a declared
file is deleted. The full check still catches both.

## Alternatives considered

The full check before each commit catches more before a push, but repeats work that CI requires
anyway. A list in the hook that maps files to tests sits far from the tests it describes. Checking
only staged files skips the type check. A harness hook covers one harness only.
