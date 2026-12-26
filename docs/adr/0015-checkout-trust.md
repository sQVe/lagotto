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

Show the same patches as Git on the command line, with one exception. The files of a branch include
its `.gitattributes`, and two rules there hide code: with `-diff`, Git shows a file without its
lines, and with `ident`, it leaves out what a line holds between `$Id:` and `$`. A reader may not
trust the branch, so it must not decide what they get to see, as in
[ADR 0025](./0025-repository-file.md). When a rule of the branch hides code in a file whose name is
one of code, read the diff of that file by the rules of the commit that the review compares with. Do
the same for `.gitattributes` itself, so that a rule cannot hide the rules.

When that code has no space in it, Git replaces it on the disk with an id as it checks the file out,
but the commit still holds it. Compare the staged content of such a file instead.

A rule that this commit has too counts as always, and so does one that the reader made in Git's own
folder. So do all rules for other files, such as documents, lock files and `package.json`, which
then say "Binary files differ". So do rules about anything else, such as line endings and Git LFS.

## Consequences

Reviewing a checkout carries the same risk as running Git in it, so a hostile checkout can run code
as the user. Repositories that depend on filters, such as Git LFS, produce the same patches in
Lagotto as on the command line.

A bundle or other generated code that a branch marks with `-diff` shows all its lines, until the
rule is in the base. A file that is read by the rules of the base also does without the line endings
and filters that the branch gives it, and shows the ids that Git wrote into it. It can then show
more changed lines. A Git that is too old to read rules from a commit hides the code as before.

Code that is only on the disk, between the signs of an id, stays out of the review when nothing else
in the file changed. Git takes that file for an unchanged one, and never commits the code. Code that
Git replaced on the disk stays out while the rest of the file has edits that are not staged, because
the review then has to show those.

## Alternatives considered

Overriding the helpers on each call, for example with `core.fsmonitor=false` and empty filters,
would change the patches of filtered repositories. It would also stay incomplete as Git adds new
helpers.

A trust prompt or an allowlist would ask about checkouts the user already trusts with Git, while
Git's ownership check already covers the case where the checkout belongs to someone else.

Running Git in a sandbox would need different tools on Linux and macOS and would block helpers that
legitimate repositories rely on.

Reading every file by the rules of the base would need no list of rules that hide code. It shows
files as changed that nobody touched when a branch adds a rule for line endings, and compares files
that a branch moves to Git LFS with the pointers to them.

A note in the header of the file would keep the patches the same as those of Git. The reader would
have to find the code elsewhere, and nobody looks for code that a line does not show.
