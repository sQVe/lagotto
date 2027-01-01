# ADR 0020: Keep commands and hotkeys in one table

**Date**: 2026-12-22\
**Status**: Accepted

## Context

A hotkey is shown in tooltips, in the command menu and beside menu actions, and is handled somewhere
else. Written separately, those places drift apart, and Linux and macOS use different keys.

## Decision

Name each command and its keys once, in one table. Everything that shows or handles a hotkey reads
it. The component that carries out a command listens for its hotkey, so the table holds no behavior.

Move through a review with single letters, because those keys are pressed all the time. They work
everywhere except while the reader types or behind an open menu.

The command menu lists the whole table, because some commands have no button whose tooltip could
show their hotkey.

Start the command menu with a few rows that never move, so that a hand can learn where they are. A
row with nothing to do is dimmed, not gone. The other commands are one step inside, in the list for
the current file, the queue, the filter or the view. Typing finds every command from any list,
because whoever knows a name should not need to know its list. The list of hotkeys searches nothing
but itself, because its field says so. It also finds a hotkey by its keys, so that a reader can look
up what a key does.

Inside a list, look there first, and in the others when nothing there has every word. Leave out what
has only some of the words, because Enter runs the first row and could mark a file as viewed that
nobody read. A command that marks something as viewed, clears files or deletes comments comes first
from another list only by its whole name. When other words fit it best, show only the harmless rows
of the open list, even if that leaves none.

No button opens the command menu, to keep the window calm.

Ship other words for every command and setting, because a reader who comes from another tool knows
other names. A command found by its own name comes first, so the words never change what a known
name does. Deleting all comments is the exception: it comes first only when every word fits it and
one of them means deleting, such as delete, remove or clear. A reader who types “all comments” wants
to see them, and undoing the delete works only until the page reloads.

Enter runs every command in the menu, also one that only has a hotkey, because readers expect it to.

Use Ctrl+P to go to one file and Ctrl+F to search the text, as in editors and browsers. Search the
text beside the diff and file names above the tree, so that the files stay in view next to the
matches. Ctrl+F in its field closes the search again, because a key that opens something should also
close it. Typing leaves the diff where it is, with every file in it. The reader came from there, and
wants to read the code around a match. Going to a match moves the diff, and Backspace undoes that.

Enter in the search goes to a match and puts the keyboard in the diff, as in Vim, because the reader
wants to read the code around it. Enter goes on from match to match there too, as long as the search
shows, because hands used to browsers press it again and again. It also works while letters are
turned off, when N does not. When nothing is found, the reader stays in the field to type something
else. A slip after Enter runs a letter in the diff, which is the price of reading on at once.

Go to the field that filters the files with /, because readers do it often and expect that key for
it. It opens the sidebar when that is closed. The field shows the key while it is empty. The key
works with Shift and without, because many keyboards need Shift to type it. Text search has only
Ctrl+F, so that each field has one key.

Filter files, the View menu and the list that B opens close for Ctrl+K, Ctrl+P and Ctrl+F, because a
reader goes from one list to the next without closing the first. A dialog such as Settings keeps
those keys off.

Shift makes the same key bigger or turns it around, so J goes to the next change and Shift+J to the
next file. A letter with Shift is another key, and does nothing when the table does not name it.
Backspace takes back each step to another file, because reading goes on from the place that was
left. While Shift+J or Shift+K is held down nobody reads the files on the way, so one Backspace goes
back to where the hold began. P does nothing.

Mark a file with M, for mark, and not with V. V selects in Vim, so a hand used to that would mark a
whole file that nobody read. Enter would do the same after one press too many, because it opens
files and goes to matches. So would Shift+Space, when Shift is held too long after Shift+J.

N goes to the next place in the list beside the diff and Shift+N to the previous one, as N goes to
the next match in Vim. It is one key for every list, because the reader does the same in each. A
closed list first shows again, so that the reader sees where they are in it. A search starts again
from the top, as Enter does there. The other lists say where they end. All steps count as one for
Backspace, because the reader wants to go back to what they were reading. Space marks the place that
N went to and stays there, because the list says what comes next, and not the diff. On a line that
did not change it says so, because marking a change nearby would surprise the reader.

A key that is held down goes on when it moves through the review and another key goes the other way,
because one step too many then costs nothing. Those are J, K and N, with and without Shift, Ctrl+D
and Ctrl+U. Backspace has no key that goes forward again, and the other keys change or open
something, so each of them needs its own press. A held Shift+J or Shift+K stops between the queue
and Files, because the reader should choose to go on there. A repeat that comes before the last step
is drawn does nothing. Otherwise the steps pile up on a slow computer and go on after the reader
lets go.

Scroll half a page with Ctrl+D and Ctrl+U, and go to the start with G G and to the end with Shift+G,
because hands used to Vim press them while they read. They keep Ctrl on macOS, as in Vim there. Half
a page keeps the current change while a part of it is on screen, so that Space marks what the reader
was reading. At the end of the review the last file becomes the current one instead, as after any
other scroll to the end. G G has no menu, because hands used to Vim know it. After one G, every
other letter does nothing, except D, so that a slip marks nothing. With the keyboard in a list,
these keys move through the list. A click on a file in the tree puts the keyboard in the diff, where
the reader looks.

Center the current change with Z Z, as in Vim, because J and K leave it anywhere on the screen.
During a search it centers the match, until the reader scrolls away from it. It works from the lists
beside the diff too, because their rows lead to a place in it. A setting that always centers would
move the code at every J, which [ADR 0004](0004-diff-renderer.md) avoids. After one Z, every other
letter that reaches the diff does nothing, as after G, and it has no menu for the same reason.

Two keys in a row are fine when the first one opens a menu that shows the second. Then one letter is
enough for a group of commands, and nobody has to remember a pair. B opens the list of what can be
beside the diff, so a new kind of thing there gets a row and not a hotkey. Its rows reuse the
letters of the commands that open the same things.

Select lines with V, as in Vim, or with Shift and the up or down arrow, as in editors. Both start
with the first line of the current change that is not viewed, so that a reader who came there with J
starts at what is left. With no change on screen they take the first line there.

After Shift+V, J and K add lines without Shift, as in Vim, from the line where the reader is. The
same goes once lines were added with Shift, because the same lines on screen should not act in two
ways. That ends when the reader lets go or selects something else, and when Space marks the lines,
because an act on selected lines ends that mode in Vim too. Space then selects no next line.

While whole lines are selected, the keys that go from change to change go from line to line, until V
or Escape clears the lines. V leaves as it does in Vim, and holding it down leaves the lines
selected. The hand then stays on J and K, and Shift still makes the selection bigger. H and L go to
the old and the new version side by side. A selection by the page stops at the last line that is all
on screen, so that Space never marks lines that nobody has seen. Selected characters leave these
keys alone, because they are mostly there to be copied.

Copy what the reader is at with Y, together with its path, line numbers and code, because they often
ask about code somewhere else. Y is the key for copying in Vim. Lists beside the diff copy the row
that has the focus. Say what was copied or that nothing was, because a copy shows nothing by itself.
The browser allows a copy only just after a key press, so give up when the code takes too long to
read. Shift+Y copies all comments, which is the same act for the whole review.

Give a letter to what a reader does many times in a review. Changing the width of the diff and the
branch to compare with have none, because they are picked about once. Both are in the command menu.
Commenting on the whole review has none of its own either, because C does it in the list of
comments, and B opens that list from anywhere.

Undo with U as well as Ctrl+Z, because U is what a hand used to Vim presses right after a mistake.
The menu shows Ctrl+Z, which other programs taught. Redo with Ctrl+Shift+Z or Ctrl+Y, as in a
comment field. Ctrl+R still loads changes. W shows only new edits.

In a text field, take the keys of a terminal that nothing else uses, because hands used to a shell
press them there. Ctrl+W deletes a word, Ctrl+U deletes to the start of the line, Ctrl+D deletes the
next character and Ctrl+E goes to the end. Only a space ends a word for Ctrl+W, so that it deletes a
whole path, while Ctrl+Backspace stops at each sign. The other keys of a terminal keep what they do
in Lagotto or in every other program, such as Ctrl+A, which selects all, and Ctrl+K.

Speech input can press single letters by accident, so a setting turns them off, as WCAG 2.1.4 asks.
Then / and ? do nothing either, and no hint shows a key that does nothing. The command menu still
runs every command. Stop the letters in one place, before anything hears them, so that no new hotkey
can forget the setting. An open menu still uses letters to find a row, because it runs nothing.

Show the hotkeys on a picture of the keyboard with ?, because a picture teaches more keys than
labels on buttons do. Draw it from the table, where every command has a short name for it, so that
it shows the keys that really work. It has the letters where most keyboards have them, whatever
keyboard the reader has. While letters are turned off it leaves them out, and Ctrl+K opens it.

Load newer changes with R, because a reader is expected to do it often while an agent works. Q, for
queue, adds a file to the queue, and Shift+Q moves it to the end. Both stay on one key, so that a
hand learns one place.

Ctrl+R loads changes too, because readers already press it for that in a browser. Handle it before
the browser does, and also while the reader types or behind an open menu, because reloading the page
would lose their place. No list or tooltip shows it, so that one command has one key to learn. F5
still reloads the page.

Going to a file finds every changed file, also a hidden one, and says that it is hidden. Going there
keeps the filter, because the reader wants one more file and not all of them. A pasted path can have
line numbers, as Y, editors and compilers write them. The lines are selected then, so that the next
key acts on them. A number past the end goes to the last line, because the file may have changed
since it was written. In a rendered document the reader goes to the closest block, and nothing is
selected. Files that did not change come after those, and only once something is typed, so that the
list still starts as the change. Match the letters with a small function of our own, because the
rules for ranking are few.

The test and the style sheet of the current file are the exception, and so is the code of a test or
a style sheet. They come below the last two files before anything is typed, also when they did not
change. Whether a test needed the change too is a question about the change, and no other list names
a test that stayed the same. Match them by name only, and show nothing when a test in another folder
could be for several files, because a wrong file is worse than none. Look for them when a file
becomes current, so that no row moves under the finger.

## Consequences

A new command shows up in the list by itself. Four hotkeys are also written outside the table, so a
change there has to be made in both places. The file tree and the lists beside the diff read the
keys that scroll themselves, because the focus is in them. The diff handles the keys that copy and
select, because only it knows the selection. It hears the letters before the rest of the review,
which would go to another change. They work wherever the focus is, because a click on a button takes
the focus but leaves the selection on screen. The browser keeps them in a text field or dialog, and
for text that it selected itself. Selecting code clears that text, so the latest selection is the
one to copy. With two diffs on screen, each keeps its own selection and shows it. The one with the
focus copies if something is selected in it, or else the one with the latest selection. The diff
handles Space too, which a focused control or text field can need for itself. The Markdown button
writes the keys of the command menu itself.

The table leaves out the keys that select files in the tree, such as Ctrl+Space, and those that go
from line to line in the diff, because they only work there. The same goes for the keys of a
terminal in a text field. The command menu and the picture therefore do not show them, but do show
V, which starts selecting lines.

A browser on Linux closes the tab with Ctrl+W before the page hears it, so that key only works in
the desktop app there. In a field of one line, these keys delete with `execCommand`, which browsers
advise against and may remove. Nothing else keeps undo and redo right in such a field.

A new reader learns of the command menu and the picture only from tooltips, documentation and each
other.

Somebody has to write the other words for each new command. The type checker asks for them. When
nothing fits, a command that shares one word with what was typed can still show on the first list.

## Alternatives considered

A second set of hotkeys for readers who use Vim would mean two sets to learn, show and test. The one
set takes from Vim only what hands press while they read.

S for the queue is easier to reach than Q, but no word in the app starts with it.

Writing the keys at each control needs no table, but nothing would catch a tooltip that shows the
wrong keys.

Keeping Enter in the field of the search would work as in browsers, but reading on would take
another key each time.

A package for loose matching needs less code of ours, but is one more dependency.

An AI model finds a command from other words about as well, but it needs a key and a connection, and
sends out what was typed.

A first list with every command needs no extra step, but has to be read from the top each time, and
its rows move as commands come and go.

Letting people change the hotkeys would need storage and conflict handling that nobody has asked
for.
