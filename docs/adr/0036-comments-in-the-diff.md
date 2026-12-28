# ADR 0036: Write comments under the lines they are about

**Date**: 2026-12-25\
**Status**: Accepted

## Context

A reviewer writes many short comments while reading, and one comment can be about several places in
a file. The reader has to see what each one is about without losing the code around it.

## Decision

Show a comment under the last of its lines, in the column of that version, as an annotation of the
renderer in [ADR 0004](./0004-diff-renderer.md). It pushes the code down instead of covering it. The
diff view owns the box and the renderer only gives it a place, so a page that is drawn again keeps
the text, the cursor and an unfinished input method.

Put a comment about the whole file under its header, even when the file is closed. A picture or
binary file has no lines to point at. The header tells the reader which file the comment belongs to,
so it needs no joining line. Shift+C always chooses the file. C chooses it when there is no
selection or current change.

Join a line comment to its lines with a line in the gap beside the code: solid beside those lines,
dotted past the ones between them. Light up the lines of the comment that is pointed at or written
in, and fade the other joining lines. Underline characters instead, because a line beside the code
cannot say which words are meant. All the text of a line counts as the line, because the space
around it says nothing.

A comment about lines beside each other does not name them, because the joining line shows them.

A comment on a line that is hidden sits at the nearest line that shows. Name its own line there, and
draw the bend dotted, so that it does not seem to be about the other one.

A comment on the whole review has no line or file. Write it at the top of the comments list beside
the diff, so the reader keeps their place in the code. Keep the same editor, attachments and rules
for saving and undoing a deletion.

Save while the reader types. Let the reader choose whether Enter or Shift+Enter ends the edit,
because people are used to both. Until they do, Enter starts a new line, so that none ends a comment
by mistake. There is no button to save or cancel, and only a failure says anything. Save one text at
a time and then the latest one, so that an older text never replaces a newer. A page that closes
cannot wait for that, so send the latest text at once then. The host saves texts in the order they
arrive. An empty comment goes away when the reader leaves it. Undo every delete, one by one, because
deleting asks no question. Offer that in a message for a few seconds. It must not stay over the
code, and the hotkey still works after it.

Keep the comments of a line in the order they were written, and put one that comes back where it was
among them, because a comment can go on from the one above it.

Let the reader delete all comments at once, because those of an earlier round would otherwise be
copied again. Undo that as one delete. Never delete comments because the reader copied them or
loaded changes. Offer it only in the command menu, without a button elsewhere.

Draw Markdown as [ADR 0039](./0039-markdown-field.md) says.

Give each comment its own history to undo. The browser has one for the whole page, so there an undo
in one comment could change another without the reader seeing it. The browser asks the field that
was typed in last to undo, wherever the focus is. A comment refuses that unless the focus is in it.

Keep the page of a comment that is being written, however far the reader scrolls. Without the field,
the next letter would run a hotkey.

In a rendered document, put a comment under the whole block, such as a paragraph or a list item, and
save the characters that the selected words were written as. The parser says where it read each
word, because a search could find the same word in an address. When some text has no such place, or
the selected words are apart in the source, as in two cells of front matter, the comment is about
the lines of the whole block.

Copy all comments as one Markdown text for whoever makes the changes, which is most often an agent.
Quote the code of each comment, because the line numbers are wrong after the first edit. Give the
place as editors write it, such as `src/a.ts:10:3-6`, and never point there with an old line, which
would open another one. For characters, quote the whole lines and then the characters. When the code
changed since, quote only what it was, because the new place is a guess. Quote what the reader wrote
too, so that Markdown left open in one comment cannot take in the next. Show � for a line break in
the name of a file, because what follows it would read as text of its own. Keep the rest of the name
exact, so that it can be found. Shorten long code and say by how much.

Copy one comment, or code without a comment, in the same form. Only a copy of all comments counts as
handing them over, because a reader copies one place to ask about it.

Keep a comment in the list, and in the copied text, when its file leaves the review. The reader
would otherwise not notice that it is gone. Show it last, with the code it was about in the copied
text. Let the reader delete it there, because the diff has no place for it, and a file often leaves
because somebody did what the comment asked.

Leave the changes unmarked when the reader comments, because a question about a line does not mean
that it is viewed.

## Consequences

The code moves down when a comment appears. Starting or ending an edit moves it only when the
markers of the Markdown at the cursor need another line. Nothing in the comment says how to end an
edit, because clicking elsewhere does it and the text is already saved.

One comment shows in both the source and the rendered text of a document.

## Alternatives considered

A column beside the code keeps the lines together, but takes the width that two versions need.

An empty strip for the buttons of the selected lines would never cover text, but every diff would
have a blank edge, and two stacked buttons are taller than a file of one line. A blur behind them
fades letters out halfway, which looks like a fault.

Copying only the places is shorter, and an agent can read the code itself. But it reads the wrong
lines once it has edited above them.

Buttons to save and cancel are common in code review, but there each comment is sent to someone.
Here the comments are the reader's own until they share them.
