# ADR 0035: Run the reader's own editor command without a shell

**Date**: 2026-12-24\
**Status**: Accepted

## Context

A reviewer who wants to change a line has to find it again in their editor. Editors, terminals and
running sessions all take a file and a line in their own way. File names come from the branch under
review, so they must never run as a command.

## Decision

The reader writes the command in Settings, with `{file}` and `{line}` where those go. It is the same
for every repository, and `lagotto.json` cannot set it. Lagotto does not guess one, because
`$EDITOR` does not say which terminal to use or how to give a line.

The host splits the command into words first and fills in the path and the line after that, without
a shell. So a file name stays one argument, whatever is in it. It refuses a word that has both a
space and one of the two, such as `sh -c "nvim {file}"`, because there a file name could run.

The page sends only which file of the review and which line. The host reads the saved command and
finds the path. It takes the program from `PATH`, and never one from inside the repository. The
program gets a `PATH` without folders of the repository, so what it starts does not come from there
either.

## Consequences

Every editor works, also in a terminal or through a script, and Lagotto has no list of editors to
keep up to date. More than one step needs a script of the reader's own.

The page can save settings. So a security hole in the page could save another command and then start
it. We accept that risk to keep the command in Settings with the other choices.

## Alternatives considered

A list of editors found on the computer needs no typing. Lagotto would have to know each editor and
each terminal, and still need a command for the rest.

The system's default program needs no setting, but it takes no line.

Letting people write the command only in `settings.json` closes the hole above, but is harder to
find and to get right.
