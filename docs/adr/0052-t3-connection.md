# ADR 0052: Read T3 through the list for its own apps

**Date**: 2026-12-28\
**Status**: Accepted

## Context

The reader works with coding agents in T3 and reviews their branches in Lagotto. They want to see in
Lagotto what T3 works on, also on their other computers, and to go to the thread that is open in T3.
Lagotto needs a source for that which cannot change anything in T3.

## Decision

Read the list of threads that T3 has for its own apps. It is the only one that says which thread is
open, and it also says where each thread works and what it does. So one sign-in is enough for all.

The reader connects once in Settings for each computer. Lagotto never connects by itself. They make
a “Read only” link in T3 and paste it, and Lagotto trades its code for a sign-in. It asks T3 for one
that can only read, whatever the code allows, and takes no other.

Find the T3 on this computer in the file that it writes when it starts. A link for another computer
says where that one is, but T3 gives only a code for a linked computer. Find the addresses of those
in the database of T3 on this computer, which is only read. Offer such a code only to linked
computers, never to this one, and only where the right one answers. Take a link of this computer
over the local network too, and send its code to the address on this computer. Send a code and a
sign-in over an encrypted connection only. Follow no redirect, which could take them elsewhere.

Keep the sign-ins in a file of their own that only the reader's account can open. The page never
gets them. Disconnecting deletes them all.

Show what T3 does beside the base of the branch on screen and in the list of branches: it works, or
is idle. The reader wants no more states than these two, so an agent that waits for them or failed
is idle too. When several work on a branch, one that works counts. The state never moves a branch
that is here in the list, and never reloads a review.

Start the list of branches with those that have a thread in T3, from all projects, because the
reader goes between these the most. The one whose thread was opened last comes first. Name the
thread, and let the reader search for its title. When there are many, here and elsewhere together,
leave out idle ones first.

Find a thread on this computer by its folder. Find one on another computer by the remote of the
repository and the branch, because folders there mean nothing here, and name that computer.

Ask every second while the window is visible, and less often when it takes long, because T3 tells
others nothing by itself. Leave out threads that are settled or archived, which the reader is done
with, and those that T3 shows inside another one, such as subagents.

List the branches that T3 works on elsewhere and that have no worktree here after those that do,
because the reader wants to review those too. Enter must not get one by chance, so the list never
starts with one. With nothing else to list, it starts with the branch on screen. A review needs Git
and the files on this computer, so it can only show pushed work. The tooltip of the state says so.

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
its name is the work that this connection takes away. T3 saves when a thread was opened on the
computer that the thread runs on, also when the reader opens it from elsewhere.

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

When T3 answers in another way than Lagotto knows, show no states, stop following and say so.
Reviews do not depend on it.

Without T3, reviews work as before. Only Settings says what is wrong.

Lagotto has no system for extensions. T3 is the only program of its kind here, so the shape of one
would be a guess. The code for T3 is one module instead.

## Consequences

A sign-in lasts 30 days. After that, the reader connects again.

T3 lets no program end such a sign-in. After a disconnect, the reader has to revoke it in T3 on each
computer, or it ends after 30 days. Lagotto forgets it either way, and says so.

T3 lists only the 25 threads that were settled last, so opening an older one does nothing. The whole
list would grow without end, and is asked for every second.

What was open on another computer before Lagotto looked there for the first time does not count,
also right after the reader adds it.

One computer cannot be removed by itself. Disconnecting removes them all.

The list is private, so states and following can both break with any update of T3. Only one file of
Lagotto knows its shape for that reason.

The reader connects each computer that is linked in T3. T3 does not let a sign-in that can only read
see their addresses.

With several linked computers, each can get a code that is for another one. They all belong to the
reader, and refuse it.

The database is private too. When an update of T3 changes it, only a whole link connects another
computer. Computers that are connected already stay so.

Other programs of the reader can open the file with the sign-in, as they can with that of most
command line tools. All it allows is reading threads.

States of another computer that no longer answers go away after 15 seconds.

A remote is asked once for each load and each change of state, not every few seconds. A push while
the agent goes on working shows when it stops. In a clone that lacks some objects, Git can fetch a
few of them to answer.

The list cannot tell what is on the disk of another computer, such as edits or commits that are not
pushed.

## Alternatives considered

T3 has tools for other programs, through MCP. Those keep working when T3 updates, and pass questions
on to linked computers. They do not say which thread is open, and T3 refuses their sign-in for the
list that does. The reader would connect twice, which is more work than an update of Lagotto now and
then.

The title of T3's window names the open thread. Titles are not unique, and each desktop gives them
in its own way.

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
