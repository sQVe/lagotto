# ADR 0040: Keep attached files outside the comment, and link to them

**Date**: 2026-12-25\
**Status**: Accepted

## Context

A comment can need a picture or a log. What the reader attaches is often a screenshot that is only
on the clipboard, or a download that goes away soon. The comment then goes to a coding agent, which
can open a file on this computer.

## Decision

Copy each attached file into the `attachments` folder of the data folder, in a folder named after
its content, so that the same file takes its space once. Put an ordinary Markdown link to the copy
in the text of the comment, and draw that link as one piece: a picture, or a name.

Let a file that is on its way finish when the area beside the diff closes, because nobody waits for
a copy that they do not see. Go on with the comment in the main diff, which stays. Say there too why
a file did not come.

Change each name to letters, digits, dots, dashes and underscores, so that no name breaks the link
or a command.

Read only files in that folder for the page, because the text of a comment can name any path. Show a
picture of more than 16 MB as a name, because the page gets it as text and has to draw it. Do the
same for one with more pixels than the diff draws.

Never delete an attached file. An undo, another comment or an agent can still need it.

## Consequences

Undo, saving and copying need nothing for attachments, because these are text. An agent gets a path
that it can open.

The folder only grows, until the reader empties it. The links hold the full path, so they break when
the data folder moves. Such a link shows as a name, and stays in the text.

## Alternatives considered

A list of files beside the text of each comment needs a new save format, its own undo and its own
place in what is copied to an agent. It also cannot say where in the text a picture belongs.

A link to the original file needs no copy, but a pasted picture has no file, and a browser does not
say where a picked file is.
