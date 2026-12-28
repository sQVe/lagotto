# ADR 0052: Read T3 through its tools for other programs

**Date**: 2026-12-28\
**Status**: Accepted

## Context

The reader works with coding agents in T3 and reviews their branches in Lagotto. They want to see in
Lagotto what T3 works on, also on their other computers. Lagotto needs a source for that which keeps
working when T3 updates, and which cannot change anything in T3.

## Decision

Ask the T3 server on this computer through MCP, which it has for other programs. It passes questions
on to the computers that are linked in T3, so Lagotto keeps no list of computers and needs no SSH.

The reader connects once in Settings. Lagotto never connects by itself. They make a code in T3 and
paste it, and Lagotto trades it for a sign-in. It asks T3 for one that can only read, whatever the
code allows, and gives back one that can do more.

Send the code the way T3's own page does. That page is private and can change with an update of T3,
which then stops new sign-ins and leaves the ones that Lagotto has. Say so when it happens.

Find the server in the file that it writes when it starts. Use the code and the sign-in only on this
computer, and follow no redirect, which could take them elsewhere.

Keep the sign-in in a file of its own that only the reader's account can open. The page never gets
it. Disconnecting deletes it and tells T3 to forget it. When T3 cannot, say so.

Show what T3 does under the branch on screen and in the list of branches: it needs the reader,
works, or is idle. A thread that failed needs the reader too. When several work on a branch, show
the first of these that applies. The state never moves a branch in the list or reloads a review.

Find a thread on this computer by its folder. Find one on another computer by the remote of the
repository and the branch, because folders there mean nothing here, and name that computer.

Ask every three seconds while the window is visible, because T3 tells other programs nothing by
itself. Its list of threads lacks the branch, so read a thread once for each state it is in. Leave
out threads that are settled, which the reader is done with, and those of subagents: reading one
tells T3 that its answer arrived.

Without T3, reviews work as before. Only Settings says what is wrong.

Lagotto has no system for extensions. T3 is the only program of its kind here, so the shape of one
would be a guess. The code for T3 is one module instead.

## Consequences

A sign-in lasts 30 days. After that, the reader connects again.

Other programs of the reader can open the file with the sign-in, as they can with that of most
command line tools. All it allows is reading threads.

A state can be a few seconds old. One of a computer that no longer answers goes away after 15
seconds.

MCP cannot tell what is on the disk of another computer, such as edits or commits that are not
pushed.

## Alternatives considered

T3's own app gets each change at once over an internal connection. That one is private, can change
with every update, and needs a connection to each computer.

The `t3` command needs no sign-in. It took 1.5 seconds for each list, and cannot ask about another
computer.

The keychain of the system would hide the sign-in better. Linux computers do not all have one, and
the host runs without a window.

Other programs send the reader to T3's page in the browser, which then goes to an address of the
computer that asked. Lagotto can run on another computer than the browser, and nothing answers at
that address there. The page can also ask the reader to sign in to T3 on the web first.
