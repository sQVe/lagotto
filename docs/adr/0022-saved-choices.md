# ADR 0022: Let the host save the reader's choices

**Date**: 2026-12-22\
**Status**: Accepted

## Context

The page's own storage belongs to its address. Every worktree has another port and Electron another
profile, so the same reader got different choices in each.

## Decision

The host saves the choices in two versioned JSON files. What Settings shows is in `settings.json` in
Lagotto's config folder, so that readers can keep it with their other settings. What only means
something on this computer is in `choices.json` in the data folder: the sidebar, its width, the
grouping, the repositories that were opened and what to hide in each, because that goes by path.

The folders follow the system: `XDG_CONFIG_HOME` and `XDG_DATA_HOME` when they are set, otherwise
the usual places on Linux and macOS. They are the same for the browser, Electron and every
repository. When a file is a link, the host changes the file that it leads to.

A window sends only what the reader changed. The host adds it to what the file holds at that moment,
under a lock that all hosts share, and replaces the file in one step. A file that the reader hides
from a menu goes to the host as one more pattern. What they type to hide replaces the whole list,
because they edit it as one text.

What to hide depends on how a repository names its files, so `choices.json` keeps it for each
repository. A repository goes by its shared Git folder, as for
[viewed files](./0023-viewed-files.md), so all its worktrees hide the same. Every other choice is
the same everywhere, also what to hide in all repositories.

A reader can give a project another name, because two folders often have the same one. The name is
in `choices.json` too, and Lagotto uses it wherever it shows a project. Without one it uses the name
of the folder, so an empty name puts that back. The branch that counts as the default one of a
project ([ADR 0026](./0026-compared-changes.md)) is there in the same way, and not in
`lagotto.json`, because a branch could then choose what it is compared with.

Removing a project only takes it off the list. `choices.json` notes it as removed, and what it
hides, its marks and its comments stay, so removing asks nothing and can be undone. A removed
project does not open by itself at a start, and opening it again puts it back on the list. Removing
the project on screen goes to the review that the reader left last in another project. It opens no
folder where another branch is checked out by now, because the reader did not choose that one.
Without such a review, the start page shows.

When each branch was last opened is in `opened.json` in the data folder, apart from the choices. It
changes with every load, and a new version of it must not stop an older checkout from saving
choices. The list of branches needs it to put the last ones first and to mark those that changed
since. So it also holds a hash of the commit and of when each edited file changed, from just before
the review was read. The time of the last change alone cannot tell, because a commit that comes in
can be older than the visit. When the file cannot be used, the list goes without and says nothing.
Keep the 1000 most recent visits so that reading the list stays cheap even after years of use.
Forgetting an older visit loses its change indicator but leaves marks and comments alone.

Where the reader left each branch is in `places.json` in the data folder, for the 1000 branches they
were in last. It holds some of the code on screen, because line numbers alone go wrong with the
first edit above, and the review finds that code again as after a load
([ADR 0014](./0014-review-snapshot.md)). When none of it is left, go to the closest line number, or
to the next file. Filters, searches, folds, the choice between text and preview in one file, and the
area beside the diff are not saved. A forgotten filter could hide files that nobody reviewed, and
the others are quick to redo. When the file cannot be used, reviews open at the start and the page
says nothing.

The last visit in `opened.json` is the last review, and a start without a folder opens it. When its
worktree is gone, holds another branch or cannot be read, the window lists the reviews that were
opened last instead. Never open another branch by itself, because the reader could take it for the
one they left. Because it decides what opens, a start says when `opened.json` cannot be used.

A run of the development app with `--repo` is a trial. It reads the places and the visits but keeps
new ones only until it stops, so that a check in the same data folder does not move the reader.

Electron remembers the size and the position of the window, and whether it was maximized or in full
screen. It keeps them in its own data folder, so in development each worktree remembers its own
window ([ADR 0012](./0012-worktree-development.md)). A trial opens in the usual size and saves
nothing. Wayland does not let an app choose its position, so there only the size comes back. On X11
with a fractional scale, the window grows by a pixel or two at each start, and leaving full screen
can lose the size from before. Accept that, because saving it ourselves takes much more code to work
around the same systems.

A file that cannot be used never stops a review. The page uses the defaults and says what is wrong.
The next choice replaces a damaged or too old file. Opening a repository alone does not. A file from
a newer Lagotto, or one that cannot be opened, is left alone, and nothing is saved until that is
fixed. What the page says about a file stays until a save replaces it or the reader closes it.

## Consequences

Windows do not lose each other's choices, except in a list of what to hide that the reader types. An
open window shows another one's choice only after a reload. Each new choice changes the version, so
an older checkout stops saving once a newer one has saved. Development shares the choices with
everyday use unless `XDG_DATA_HOME` and `XDG_CONFIG_HOME` say otherwise.

## Alternatives considered

Electron's own data folder needs no code to find, but the browser has none, and
[ADR 0012](./0012-worktree-development.md) keeps it separate for each worktree.

A file for each choice needs no lock, but a version for each and many files to explain when
something is wrong.
