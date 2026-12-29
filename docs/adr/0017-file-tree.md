# ADR 0017: Draw the file tree with Pierre Trees

**Date**: 2026-12-22\
**Status**: Accepted

## Context

Reviewers need to see where changed files sit in the project. A tree needs nested folders, keyboard
navigation and screen reader support, and must stay responsive with thousands of files.

## Decision

Draw the changed files with Pierre Trees’ JavaScript API in an Effect UI mount. Lagotto owns the
file order, the current file and the details shown on each row.

Show one tree of folders by default, because it matches the project reviewers know. Let them switch
to groups of code, tests, docs, config and generated, in that order, because reviewers find fewer
defects in files that come late. Decide the group from the path. Let `linguist-generated` in
`.gitattributes` overrule it, because hosting sites already read it.

Give a folder that holds one changed file no row. Show its name after the name of the file, because
in a small change such folders would take about half of the rows and say little. Count the files of
the whole review, not those left or those in the filter, so that rows keep their shape while the
reader works. The file name gets its room first, since the header above the code has the whole path.

Put the tree under a Files heading and the viewed files under Done, which starts closed and leaves
the diff. What is left to view then is all there is to scroll through, and shrinks with every file.
Done lists plain names, because nobody has to find their way there. Files that share a name with
another one in the review show the folders that tell them apart, so a name stays the same wherever
the file goes. A search by name brings viewed files back to the diff, because whoever searches wants
every match.

Going to a file in Done shows it alone. Among the files that are left it would look as if it were
one of them, and stay there after the reader went on. Space, Escape and going to another file leave
it, and return to the file that the reader came from.

Let the reader choose what to read first in a queue above Files, which hides while it is empty. It
is a list in the order of reading, not folders. Whoever is tired or needs an answer puts a file off
to the end of it, and there is no list for later, because files in one tend to stay there. A clock
tells such a file from one that was simply added last. Position alone says what comes first, because
a label on some files makes the others look unimportant.

Call the list Queue, because the word says that files wait in order and that one can go to the end.
Review means everything that a reader does here, so “End of Review” sounded as if no files were
left.

After a file is viewed, go on in the list that it was in, and in the other list only when that one
is done. Whoever sorts through Files marks the small ones on the way, and would lose their place
there if the review went on in the queue.

Going from file to file with the hotkeys stops once between the queue and Files, and says so,
because the end of what the reader chose to read is worth noticing. The same key again goes on.
Going from change to change and marking files do not stop, since they follow the reading and not the
list.

A viewed file that changes comes first in the queue, because the reader has begun it, and says why
it is back.

Let the reader clear the rest of Files at once, after picking what to read. Those files go to Done
as not read, apart from the viewed ones, because a mark on something nobody read is worse than none.
Clearing leaves files that are viewed in part and files that a filter leaves out, since the reader
does not see that they would go. It also leaves selected files, because the rest is what the reader
did not pick. A cleared file that changes goes back to Files and says why, because nobody chose to
read it. Clearing and moving files are steps in the same history as marks and deleted comments, so a
second mistake does not cost the reader the chance to undo the first. The button on Done puts every
file back that nobody read.

Keep the keyboard in the code. A click in the tree opens a file and leaves no focus on its row,
because the arrows would then change the file while J and K change the place in the code. Two sets
of keys at once confuse a reader, and no outline makes them clear. The tree keeps its place among
the Tab stops, and the down arrow in the field above it goes there too, because some readers have no
mouse. There J and K go through the rows as the arrows do, so that one set of keys works at a time.
Enter on a file goes on to its code. Browsing with the arrows, selecting with Shift and sorting with
keys therefore take one of these steps first.

The hotkeys act on what has the outline, because a reader looks there first. Arrows in the tree
therefore go to the file, and on a folder the keys move all its files. A click on a folder gives it
no outline, so the keys are then still about the current file. So they are when a closed folder has
the outline only because the current file is in it, until the reader goes there with an arrow key. A
heading holds too much for one key, so nothing happens there. Marking as viewed does nothing on a
folder either, because it holds files that the reader has not seen. With several files selected, the
keys move those together, and the selection ends, since it was for that move. Sorting with the keys
keeps the selection so each press can move the same files past one more neighbour. Every row has a
button for the same under the pointer, because nobody finds a hotkey that shows nowhere.

Readers can drag files too, one, several selected ones or a folder. Only the queue opens a place for
them, because the reader sorts it. It stays open during the drag, because a list that slides up
would put another one below the pointer. The others sort themselves, so only their heading lights
up. The row in hand looks like the row that it was and says what letting go does. An empty list
shows its heading where it belongs during the drag, and one that is out of sight shows it at the
edge. A box to drop in would look like nothing else in the list, and the reader would have to learn
it. Dropping a file in Done clears it and does not mark it as viewed, because nobody says by
dragging that they read it. Undo puts it back in its place, also in the queue. A file that was begun
stays out of Done for the same reason as when clearing. Letting go outside the sidebar changes
nothing, because that is how people give up a drag. The library can only drag files to other
folders, so the dragging is our own.

Closing folders is how reviewers make room, so only they close them. The diff can scroll into a
closed folder without opening it, and the folder then stands in for the current file. A filter opens
every folder with a match, and clearing it closes them again. Reviewers can still close a folder
while filtering, to skip its matches. That lasts only until the filter changes. Folders can start or
stop sharing a row when files are hidden, so a row is closed when any folder in it was closed.

Reviewers can select files in the tree, and the diff then shows only those, also the ones that are
done. The tree keeps every file, so that they can add more. The first files join the current one, as
in a file manager. One file alone gives way to the next when the reviewer goes on, which is how to
review file by file. A selection is for the moment, so nothing saves it, and it never changes the
filter.

Readers who always review file by file can choose One file at a time, which is saved. The current
file is then the only one in the diff, but it is not a selection: a text search still covers every
file. Selecting several files shows those until the selection ends. All files stay the default,
because the long scroll shows how a change fits together.

The diff always follows the order of the sidebar, without the files that are done. Files and pages
keep their numbers when the order changes, so the reading position, closed files and the filter
survive.

## Consequences

Folder nesting, keyboard navigation and virtual scrolling come from the library. It works without
React. It brings in Preact, currently a beta release, and draws in a shadow DOM, so we style it
through its own variables and injected CSS.

The library draws the end of a path as the name. A file without a row for its folder can then share
its path with another one, so we number such files with characters that have no width.

A path can land in the wrong group. We join folders that hold only one folder ourselves, because the
library would join a group heading to them too. It also reads a slash as nesting, so joined names
show a character that only looks like one.

We patch the library, because it redraws every row on each scroll event once rows have details of
their own. The patch relies on those details changing only together with something the tree reports:
its files, its closed folders or the current file. After any other change, such as a file marked as
viewed, we make it redraw by setting its icons again. Each upgrade needs a new patch until the
library offers a way to keep the rows.

The patch also leaves room for one row below the folders that stick to the top. In a short list, as
in a narrow window, folders inside folders would otherwise cover every file.

We keep the selected files ourselves, although the library can select rows. It selects only rows on
screen, so it would pass by the files in a closed folder, and it copies the whole selection for each
row we add. We therefore handle the keys and clicks that select, and set the ARIA attributes.

## Alternatives considered

A flat list, as an option, would save the most rows. It would lose closing, selecting and moving a
folder, repeat long folder names in a large change, and add a choice to find and save.

Extending our flat file list would add no dependency. We would have to build and maintain nesting,
keyboard navigation and accessibility ourselves.
