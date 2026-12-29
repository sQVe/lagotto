# ADR 0041: Open things in one area beside the diff

**Date**: 2026-12-25\
**Status**: Accepted

## Context

While reading a change, the reader often needs something else for a moment, such as another file, a
search or their comments. Going there in the diff loses their place. A dialog covers the code that
they want to compare it with.

## Decision

Open it in one area to the right of the diff. It shows one thing at a time and has no tabs and no
page to start from, because things open from what the reader is looking at. What it showed before
stays behind an arrow that names it.

When something else opens in a closed area, it starts without an arrow. Back to something that was
not on screen before would surprise the reader. Ctrl+B opens the area again with the same thing and
its arrow.

The diff stays still until the reader picks something in the area. Backspace then takes the diff
back, also after the area was closed. The arrow never moves the diff, so that it has one meaning.

A picture is the exception. A click shows it over the whole page, because the reader wants to see
its details, and the area is too narrow for that. Escape or another click closes it, and the diff
stays where it was.

Keep comments about the whole review first in the list. Edit them there because they have no place
in a file. A copy of the code beside the diff says nothing new.

Letters act on the area while the focus is in it, and only those that have a meaning there. Marking
a file as viewed from the wrong side would be hard to notice. The letters that undo and load changes
work there too, because they are about the whole window. So does N, which goes to the next place in
the list and puts the keyboard in the diff there. A thin outline shows that a key took the focus to
a file in the area. The mouse brings none, because the reader knows where they clicked. The diff
gets none, because it fills most of the window.

With nothing in the area to go through, such as no comments yet, the keys that move go to the diff
and take the focus along. A reader who presses J there wants to read on, and a key that does nothing
looks like a trap. While a definition or a file is still on its way, they do nothing, so that the
keyboard is there when it comes. The keys that mark a file as viewed still do nothing there.

B opens a short list of what the area can show: the comments, the last search, the last definition
and uses, and the last file. Without it, each kind would need a hotkey of its own, and the comments
had none. A row brings back what was there, because Ctrl+F, D and O already start something new. It
is dimmed when there is nothing. The list has icons with their letters at the edge where the area
opens, and is gone after a choice, so it takes no room and is not a row of tabs. The name of the
marked icon shows at once, because the icon has no other words and the reader is choosing now.

Ctrl+B shows and hides the area, so the file list moved to Ctrl+Shift+B, which is pressed less. Ctrl
with H and L, or with the arrows, moves the focus between the diff and the area. They do not go to
the file list, because the keyboard stays in the code there. No hotkey uses Alt, because desktops
and keyboard layouts take many of those.

Dragging its edge or Resize diff in Ctrl+K sets the width. A list gets less room than code. In a
narrow window a file covers the diff, but a list takes the place of the files, so that the diff it
moves stays in view.

## Consequences

Files, comments and searches share their keys, their way back and their header. Two files can be
read side by side only when one of them is in the diff. The diff gets narrower, so it changes to one
column more often. The width and what was open are gone after a restart.

macOS uses Ctrl with the arrows to switch desktops, so readers there need H and L.

## Alternatives considered

Tabs keep more things open, but have to be managed, and most things are looked at once.

Tiles that split freely can show anything, but are much to learn, and repeat what many desktops do.

Putting it in place of the file list takes no width from the diff, but hides the files.
