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

Show what T3 does beside the base of the branch on screen and in the list of branches: it works, or
is idle. The reader wants no more states than these two, so an agent that waits for them or failed
is idle too. When several work on a branch, one that works counts. The state never reloads a review.

List the branches that have a thread in T3, from all projects, right after the last reviews, because
the reader goes between these the most. The last review stays first, so that opening the list and
pressing Enter always goes back. A branch among the last reviews is not listed again. The one whose
thread started or stopped last comes first, because T3 does not tell other programs which one the
reader opened. Count a change from when Lagotto saw it, because the clocks of two computers can
differ. For changes from before Lagotto looked, there is only the time that T3 gives, so that order
can be wrong by the difference.

Name the thread, and let the reader search for the title of each thread on a branch. List three,
here and elsewhere together, and leave out idle ones first. More would push the projects out of
sight.

Find a thread on this computer by its folder. Find one on another computer by the remote of the
repository and the branch, because folders there mean nothing here, and name that computer.

Ask every three seconds while the window is visible, because T3 tells other programs nothing by
itself. Its list of threads lacks the branch, so read a thread once for each state it is in and each
run of its agent. Leave out threads that are settled, which the reader is done with, and those of
subagents: reading one tells T3 that its answer arrived.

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

Offer the projects of this computer that T3 has and Lagotto does not, because the reader already
works in them. List one when it has a thread or when a search finds it, and say that picking it adds
it. Lagotto runs no Git in a project before the reader picks it, and the host opens only folders
that T3 itself gave since the reader connected. Leave out projects that are only on another
computer: there is nothing here to open.

Do not follow the thread that is open in T3. The reader decides when Lagotto leaves a review, and
the list of branches takes them to any thread with a few keys.

Without T3, reviews work as before. Only Settings says what is wrong.

Lagotto has no system for extensions. T3 is the only program of its kind here, so the shape of one
would be a guess. The code for T3 is one module instead.

## Consequences

A sign-in lasts 30 days. After that, the reader connects again.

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

T3's own app gets each change at once over an internal connection. That one is private, can change
with every update, and needs a connection to each computer. For a linked computer, T3 also gives
only a code without an address, so the reader could hardly make that connection.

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
