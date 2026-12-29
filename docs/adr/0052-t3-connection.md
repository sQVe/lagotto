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
computer, and follow no redirect, which could take them elsewhere. Following is the one exception:
the reader can paste a link for another computer, and that link says where to use its code.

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

List the branches that T3 works on elsewhere and that have no worktree here after the others,
because the reader wants to review those too. A review needs Git and the files on this computer, so
it can only show pushed work. Say so under the branch.

Picking such a branch fetches it and makes a worktree beside the main one. Nothing else makes one.
Refuse when the branch is not pushed, when its folder is there, or when a branch of that name here
has other commits, and say which. Work that is here never changes. So the fetch itself moves no
branch, whatever the settings of the repository say. When a branch is worked on in several places,
get it from the one whose state shows.

While a branch on screen is worked on elsewhere and not here, ask its remote for newer commits when
it loads and when the state of the work changes. That only asks, so nothing is written. Show newer
commits with the same button as changes on this computer, because the reader does the same with
both: load them. A load then fetches them and moves the branch forward before it reads. When there
are edits or commits here that the pushed branch lacks, change nothing, say why and load what is
here. Never merge or rebase, also not after a push that replaced commits.

Follow the thread that is open in T3 when the reader turns that on, because looking up a branch by
its name is the work that this connection takes away. T3 saves when each thread was last opened, but
gives that to its own apps alone, and refuses the sign-in of other programs there. So the reader
pastes a second code, because each one works once. Lagotto trades it for a second sign-in, which can
only read whatever the code allows, and keeps it apart from the first one.

T3 saves when a thread was opened on the computer that the thread runs on, also when the reader
opens it from elsewhere. So following threads on another computer needs a sign-in there. The reader
pastes the link that T3 makes for that computer, which holds both the address and the code. Send
them over an encrypted connection only.

The clock of another computer can be wrong. Count its thread as opened between the last two looks
there, by the clock here. A slow computer does not hold up the threads of this one.

When a thread on another computer is opened, go to the worktree that its branch has here. Without
one, stay and offer to check the branch out. Lagotto never does that by itself, because it writes to
the reader's disk.

Go to a thread only when it was opened after the one before, so a branch that the reader picks in
Lagotto stays until they open another thread. What was open before Lagotto started does not count.
Go at once, also in the middle of a review. The reader is in T3 then, and what they wrote is saved.
Stay when that cannot be saved. Never go to a project that they do not have in Lagotto, which could
start its programs.

Ask for that list every second, and less often when it takes long. When T3 answers in another way
than Lagotto knows, stop following and say so beside the branch. The rest does not depend on it.

Without T3, reviews work as before. Only Settings says what is wrong.

Lagotto has no system for extensions. T3 is the only program of its kind here, so the shape of one
would be a guess. The code for T3 is one module instead.

## Consequences

A sign-in lasts 30 days. After that, the reader connects again.

T3 lets no program end a sign-in to follow it. After a disconnect, the reader has to revoke it in T3
on each computer, or it ends after 30 days. Lagotto forgets it either way, and says so.

T3 lists only the 25 threads that were settled last, so opening an older one does nothing. The whole
list would grow without end, and is asked for every second.

What was open on another computer before Lagotto looked there for the first time does not count,
also right after the reader adds it.

One computer cannot be removed by itself. Disconnecting removes them all.

Following can break with any update of T3. Every part of Lagotto that asks for the list is in one
file for that reason.

Other programs of the reader can open the file with the sign-in, as they can with that of most
command line tools. All it allows is reading threads.

A state can be a few seconds old. One of a computer that no longer answers goes away after 15
seconds.

A remote is asked once for each load and each change of state, not every few seconds. A push while
the agent goes on working shows when it stops. In a clone that lacks some objects, Git can fetch a
few of them to answer.

MCP cannot tell what is on the disk of another computer, such as edits or commits that are not
pushed.

## Alternatives considered

Following could use the tools for other programs instead, once T3 says there when a thread was
opened. That needs a change in T3. The title of its window names the thread, but titles are not
unique, and each desktop gives them in its own way.

T3's own app gets each change at once over an internal connection. That one is private, can change
with every update, and needs a connection to each computer.

The `t3` command needs no sign-in. It took 1.5 seconds for each list, and cannot ask about another
computer.

Files could be read from the other computer, through T3 or SSH. T3 gives them only over its internal
connection, and to somebody who can also change them. SSH needs a setup for each computer. Both
would need a second way to build a review.

The keychain of the system would hide the sign-in better. Linux computers do not all have one, and
the host runs without a window.

Other programs send the reader to T3's page in the browser, which then goes to an address of the
computer that asked. Lagotto can run on another computer than the browser, and nothing answers at
that address there. The page can also ask the reader to sign in to T3 on the web first.
