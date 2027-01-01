# Review a branch

Create a disposable repository with `pnpm fixture`. Use the printed absolute path for both commands,
in separate terminals.

```sh
export XDG_DATA_HOME=<empty folder>
export XDG_CONFIG_HOME=<empty folder>
pnpm dev --repo <path>
pnpm dev:desktop --repo <path>
```

The empty folder keeps your own saved choices out of the journey.

Open the [T3 preview](../README.md#check-a-page-in-t3). Repeat these checks in both windows.

1. Expect `feature` against `main` and five files. The tree shows main.ts with src beside it and the
   rest below it, and the diff starts with src/main.ts. README.md shows `Committed` and
   `Working tree` added. Save a screenshot.
2. Press Page Down before you click anything. Expect the diff to scroll, with no outline around it.
   Scroll past src/main.ts and check that the tree follows. Expect the docked header to line up with
   the headers below it, or to stop left of any window buttons. Select guide.md and check that its
   header says “from manual.md” and that “Renamed without changes” is below it. Select src/main.ts
   and look for `export const count = 1;`. Select notes draft.txt and check the untracked line
   `Untracked`.
3. Select long.txt. Drag from Line 3 down the added side. Keep the button pressed, scroll past the
   first screen, then extend through Line 58. Check that the selection still starts at Line 3, ends
   at Line 58 and includes no gutter numbers. Save a screenshot. Drag from a line in the middle to
   the bottom edge and hold still. Expect the diff to scroll with the selection, faster below the
   window and not at all once you let go. Do the same at the top edge, from a line number, from
   rendered Markdown and in Split. Drag along the last line on screen and expect no scroll.
   Double-click a word in code and in rendered Markdown, then copy. Expect just that word each time.
   Triple-click in both, also where the buttons of a selection come up. Expect the whole line and
   the whole paragraph, and nothing marked as viewed. Scroll to Line 2000.
4. Scroll with the pointer over the docked header. Focus its title and use Page Down. Select a few
   words, collapse long.txt from the docked header and reopen it. The selection should be clear.
   Collapse it again. Select it in the tree and expect it to stay closed. Click its header to expand
   it. Jump back to README.md and check that the original diff is visible at the top.
5. Stop each runner and restart it with `--repo` and an empty temporary directory outside a
   repository. Expect a visible “This path is not a Git repository” error.

Follow [cleanup](../README.md#cleanup), including the empty directory.

## Go to another branch

Start in one of several worktrees of a repository. Give one a folder with another name than its
branch, delete the upstream of one, and leave one without changes. Steps 6 and 7 need the desktop
app without `--repo` and with its own data folder, because a run with `--repo` forgets what it
opened.

1. Open the app, read for two seconds and press Ctrl+O, or click the branch name. Expect the list at
   once, without “Reading branches…”. Expect at most five branches with changes from the last week,
   the current one marked. Expect no branch without changes and none whose upstream is gone.
2. Type part of the folder name. Expect its branch with the folder beside it. Press Enter and expect
   “Opening” and its name in the middle of the faded window at once, then that review, with the
   focus in the diff. Expect the review and then its code to fade in, without an empty or white
   flash. Do the same from a branch without changes. Add a file there, press R and expect it.
3. Press Ctrl+O and Enter. Expect the first branch, and its marks and comments as they were.
4. Type the branch whose upstream is gone. Expect “Remote deleted” beside it. Press Ctrl+O and
   expect the list to close.
5. Commit in the first worktree and press Ctrl+O. Expect an orange dot in place of its icon, and
   none on a branch that you never opened. Go there and back, and expect the dot to be gone. Write a
   comment there, and expect the number 1 beside it in the list of the other branch. View one of its
   files, and expect one fewer “left” beside it.
6. Reload the page. Expect the branch that was on screen. Restart the app and press Ctrl+O. Expect
   the last branches under Recent.
7. Open another repository with branches through “Open project…”, and then the first one again.
   Press Ctrl+O. Expect at most three of its branches under its name. Pick one, and expect the name
   of its repository in the header. Press Ctrl+O and Enter, and expect to be back. Click a
   repository’s name in the list, and expect all its branches. Type on without a click, and expect
   fewer.
8. Delete the folder of a listed worktree while the list is open, and pick it. Expect a message that
   says so, and the review on screen as it was.
9. In the desktop app, open a repository with 100 worktrees or more. Press Ctrl+O, and press the
   arrows at once when the list is there. Expect no pause in the fade or between the rows.

## Open another project

This needs the desktop app and a second repository.

1. Press Ctrl+O and pick “Open project…” at the end of the list. Pick any folder inside the other
   repository and expect its branch. Open the list again and expect both projects. Search there and
   expect no “Open project…” among the matches.
2. Do the same from the command menu. Then close the dialog without a pick and expect no change.
3. Drop a folder of the first repository on the window and expect its branch. Drop a folder without
   Git, and then a file. Expect a message that says why, over the same review.
4. Drop a file on the box of a comment and expect it there, as an attachment.
5. In the browser, expect no “Open project…” in either list.

## Come back to where you left

Use a repository with two worktrees on different branches, and start with `--repo` in one of them.

1. Scroll to the middle of a long file and reload. Expect the same line at the same height. Go to
   the other branch, scroll there, and go back and forth. Expect both where you left them. Scroll
   once more and reload or close the window at once, also with only the new edits on screen. Expect
   the last line you saw.
2. Add lines above that line and reload. Expect it at the same height. Then take the change back in
   all code on screen and reload. Expect code close to it. Take back the whole file, reload and
   expect the next file.
3. Do the first step in a rendered document, with the review scrolled to its end, and with one file
   at a time.
4. View the file that you are in, reload and expect it closed. Write half a comment, reload and
   expect its text.
5. Stop the runner and start it with `--repo` again. Expect the first file, because such a run saves
   no places. Do the first step without `--repo`, with a restart in place of the reload, and with a
   data folder of its own. Expect the same line.

## Start without a folder

This needs the desktop app, two worktrees of a repository and a new data folder.

1. Start with `pnpm dev:desktop`. Expect the logo, “Open project…” and “or drop a folder here”.
   Press Enter and expect the dialog for a folder. Drop a folder without Git and expect why it does
   not open. Drag one of the worktrees from a file manager to an empty part of the page and expect
   its review. Save a screenshot of the empty window in light and dark.
2. Scroll, restart and expect the same review at the same line. Restart with `--repo` and the other
   worktree, then without it. Expect the first review again.
3. Go to the other worktree and quit. Delete its folder and start. Expect “Opened last” with the
   first worktree, and no review. Go through the list with the arrow keys and open one with Enter.
4. Quit, check out another branch there and start. Expect the list with the name of that branch.
5. Resize and move the window, wait a second, quit and start. Expect the same size and position, or
   only the same size on Wayland. Do it with a maximized window. Then resize it in a run with
   `--repo`, and expect that the next start without it does not know. With two screens, leave the
   window on one, disconnect that screen and expect to see the window on the other.
6. Start the browser without `--repo` and with another data folder. Expect it to say how to open a
   project.

## Find files in the tree

In the fixture, add a test, a workflow under `.github/`, a picture under `docs/`, a
`pnpm-lock.yaml`, and a source file that `.gitattributes` marks `linguist-generated`. Replace a
committed file with a folder of the same name that holds two files.

1. Open View, at the bottom of the sidebar, and pick Group files by kind. Expect the groups Code,
   Tests, Docs, Config, Assets and Generated, in that order, with the diff in the same order. Added
   and deleted files have an A or a D at the right edge of their row, and modified files have no
   letter. Point at a row and expect how many changed lines are on screen. Click the crossed-out
   space bar in a file header and expect that number to follow. Each file header shows the lines
   added and removed, right after the name. Closed files next to each other join into one list,
   apart from the open files around it. The replaced file and its folder both have a row. Drag from
   the end of one file into the next and copy. Expect exactly the dragged text.
2. Scroll to the end. Expect the last file to sit at the bottom edge with no empty space below it.
   Expect both generated files closed, each with its reason in the header. Select one in the tree
   and expect it to stay closed and selected, also after making the window taller. Click its header
   and expect it to open. Scroll up and expect the tree to follow again. Open a branch that changes
   only the lock file and expect its code.
3. With the keyboard alone, tab to the tree. Use the arrow keys, J, K, Home and End to move, and
   Left and Right to close and open folders. Press Enter on a file and expect the down arrow to
   scroll its code. Tab back to the tree. Expect one filled row with round corners, in line with the
   search field, also after Shift with an arrow key and Ctrl+A.
4. Drag the edge of the panel, then focus it and use the arrow keys. Restart the app and expect the
   same width. Make the window small and expect the diff to keep at least 40% of it.
5. In a repository with more files than fit in the panel, rest the pointer on the tree and turn the
   wheel one step at a time. Expect the highlight to stay under the pointer without blinking, also
   on a folder pinned to the top. Expect each row to keep its own status.

## Close folders

Use the repository from the previous section, grouped by folder.

1. Open a file in a folder with several and close that folder. Expect the folder to show how many
   files it hides, filled like a selected file. Scroll the diff through the folder's files and on.
   Expect the folder to stay closed, and the fill to move to the next file once the diff leaves the
   folder. Scroll back and expect the folder filled again. Its accessible name says it includes the
   current file.
2. Search for a file in the closed folder. Expect the folder to open and show the match. Clear the
   search and expect it to close again.
3. Group files by kind from View, close another folder, then turn it off. Expect each grouping to
   keep its own closed folders. A folder that holds only one folder shares its row, as in docs/adr,
   but never with a heading.
4. Add files so that two folders in the same place hold one file each, both named index.ts. Expect
   two rows with that name, each with its folder beside it, and the path in the tooltip. Collapse
   all folders and expect both rows to stay. View all but one file of a folder with several, then
   type the name of the last one in the filter. Expect the folder to keep its row each time. Narrow
   the sidebar and expect the folder beside a name to lose its start, then to go, before the name
   shortens.
5. Make the window 900 pixels wide. Expect the filter button inside the search field and the status
   letters to stay inside the panel, and long names to shorten before the letters do.

## Filter the files

Use the fixture from the previous section, with a few more source files.

1. Expect the empty field to say “Filter files”, with only the filter button in it, and no window
   scrollbar. Type part of a path in it. Expect the tree, the diff and the count, such as “3 of 12
   files”, to follow each letter, and the field to keep focus. Two words match in any order.
2. Scroll into a file, then type something that still matches it. Expect the line at the top to stay
   put, also after Escape clears the field. Do it again with something that does not match it.
   Expect another file, and the same line as before once the field is empty. Change the same file in
   an editor, load while the field still hides it, and expect that line again. Pick a short file
   near the end of the diff, so that it cannot reach the top. Type something else and press Escape.
   Expect the picked file to be the current one, and M to mark it. Type again, press the cross in
   the field and expect an empty field that keeps the focus, and every file.
3. With the keyboard alone, tab to Filter files, open it and pick Tests. Expect only tests, the
   other kinds to fade, the button to turn orange and say how many files are hidden, a check at the
   end of the row, and the bottom of the sidebar to say it too, with a cross. Pick Docs too and
   expect it to darken and its files to join. Pick Docs again. Pick Tests again and expect every
   file.
4. Pick Tests and open a source file with Ctrl+P. Expect its row with “not in filter”, also in its
   tooltip. Narrow the sidebar and expect those words to go before the name. Pick Docs and expect
   the file to leave the list.
5. Leave out a file between two others. Drag from one into the next and copy. Expect no text from
   the file that is left out. Select text in one file, search for another and copy. Expect the
   clipboard to stay as it was.
6. With the kinds still picked, type something that matches nothing. Expect “No files match.” and “0
   of” in the count. Press Show all below the tree with Enter and expect every file, an empty field
   and the focus in the diff. While nothing matches, Tab should skip the diff.
7. Scroll into a file. Open Filter files and type `*.snap, docs/` in Hide, one letter at a time.
   Expect the tree and the diff to follow, and the same line at the top once its file is back, also
   after `*` hid everything. Type a folder in Only and expect what is in both to stay hidden. Press
   Escape and expect the focus on the button.
8. Reload, and open another worktree of the repository. Expect the same files hidden, and Only
   empty. Open another repository and expect nothing hidden. Press the button that shows the hidden
   files, reload and expect every file.
9. Hide everything. Expect “Every file is hidden.” with Show all files. Press it.

## Select files to review

Use a review with folders and enough files to scroll the tree.

1. Hold Ctrl, or ⌘ on macOS, and click a file. Expect that file and the current one in the diff,
   every file still in the tree and a bar “2 files selected” at the bottom, with a cross. Add
   another, then take the first away. Clear them, do the same on the current file and expect it
   alone. Expect the current file in bold among the selected ones. Expect selected files next to
   each other to form one block, with round corners only at its top and bottom. Clear them, scroll
   to the end of the tree, click the last file but one and add the last one, first with Ctrl and a
   click and then with Shift and ↓. Expect its row above the bar each time. Make the window much
   shorter in one step and expect the row still in sight.
2. Click a file, then another one with Shift. Expect every file between them. Shift+click one on the
   other side of the first. Hold Ctrl and click a folder twice, open and closed. Expect all its
   files to come and go, and a closed folder to look selected.
3. Click a selected file and expect to go there. Click another file and expect every file again.
   After each click on a file or folder, also with Ctrl, Shift or the right button, expect no
   outline in the tree, the down arrow to scroll the code, and J to go to the next change.
4. Tab to the tree, move with the arrow keys and with J and K, and expect the diff to follow. Press
   Space on a file and expect its current change marked, and M to mark the file. Press Q and expect
   the outlined file to move, and the outline on the next one. Go to a folder, press M and expect
   nothing. Press Q and expect all its files in the queue. Press Q on a heading and expect nothing.
   Go to a folder again and press Shift+J, then M. Expect the outline to go along and that file
   marked. Close a folder, go to the file above it and press M. Expect M and Space to go on in the
   closed folder. Select with Shift and an arrow, and with Ctrl+Space. Go up and down past an open
   folder and expect to skip it. Press Escape and expect every file, and the outline back on the
   current one. Press M and expect that file marked. From a file several folders deep, select with
   Shift and an arrow until that file is out of sight. Press Escape. Select the same files again,
   press the cross in the bar and tab to the tree. Expect the outline on that file both times, in
   sight.
5. Select several files. Press Shift+J, Shift+K, J, K, M and Space and expect to stay within them.
   Show only one file. Expect each of those keys to go on to the next or previous file in the list,
   J and K only after its last or first change. Space with lines selected marks only the lines.
6. Scroll to the middle of a selected file. Press the cross in the bar, and then Escape in the diff
   after selecting again. Expect the line at the top to stay each time.
7. With files selected, search for a name. Expect the diff to stay, and add a match. Press Escape
   twice: first the search goes, then the selection. Search the text and expect matches only in the
   selected files, and the count to name only those.
8. Press M until every selected file is viewed. Expect them in Done, and still in the diff. Press
   the cross and expect to go on at the next file. Hold Ctrl and click a file in Done, and expect it
   in the diff. Hide every selected file with the filter. Expect “Every selected file is hidden.”
   Press Show all files and expect every file that is left.
9. Run Show only this file from the menu of a file and with Ctrl+K, then Show all files with Ctrl+K.
10. Select several files, some of them in the queue. Press Q and expect all of them there, in the
    order of the tree, and every file in the diff again. Select them with Shift and an arrow, press
    Shift+Q and expect them last, with clocks, and the outline on the current file. Select them
    again and press Q. Expect them all back in their folders. Right-click one of several selected
    files and expect the menu to say how many it moves. Expect the same count with Ctrl+K. Show only
    one file, press Q, and expect the next one in Files. Clear the rest with files selected. Expect
    the selected files to stay in Files and in the diff, and the others in Done.
11. Select a file, turn the wheel over the tree to its other end, add a file there and turn back.
    Expect the tree to stay where you scroll it, and both files selected. Make the window much
    shorter in one step and expect the tree to stay. Reload and expect none.

## Review one file at a time

Use the same review.

1. Turn on One file at a time in the View menu, from the middle of a file. Expect only that file in
   the diff, the line at the top to stay, no bar and every file still in the tree. Turn it off with
   Ctrl+K and on in Settings, and expect the same line each time.
2. Click files, and press Shift+J, Shift+K and M. Expect one file in place of another, from its top.
   Press J and K past the last and first change and expect the next and previous file, at its first
   and last change. Space with lines selected marks only the lines.
3. Hold Ctrl and click another file. Expect both in the diff and the bar. Press Escape and expect
   the current file alone. Hold Ctrl and click a third file, then take one away. Expect the one that
   is left, without a bar.
4. Search the text. Expect matches from every file, and Enter to show the file of each match. Scroll
   into a file and filter by kind until it is left out. Expect the next one that matches. Scroll
   there, show all files and expect the first file at the same line as before. Filter again, click
   another file, show all files and expect to stay in that one. Press M until no file is left. Open
   one in Done and expect it alone. Go to a generated file with Shift+J and expect it open. Close it
   with its header and expect it to stay closed until you come back to it.
5. Start again with no file viewed. Mark another file as viewed from its menu in the tree and expect
   the diff to stay. Mark the first file too, reload and expect the first file that is not viewed,
   alone. Turn the choice off, reload and expect the same file first.

## Open things beside the diff

Use a review with several files and comments in more than one of them.

1. Press O at a file. Expect it beside the diff, with the focus on it and the diff still in place.
   Press J and K there and expect only that file to move. Press M and C and expect nothing.
2. Press Ctrl+B twice. Expect the area gone and the focus in the diff, then the same file again.
   Press O at a lock file and at a viewed file. Expect the code of each, also after a load, and
   where you left it after Escape and O.
3. Use the button with the number of comments. Expect their whole texts in the order of the diff,
   and an arrow that names the file. Go through them with the arrow keys and expect the diff to
   stay. Press Enter and expect the diff at the comment. Press Backspace in the diff and expect the
   place you came from.
4. Use the arrow. Expect the file again and the diff still. Press Escape. Expect the area closed.
   Open the comments and expect no arrow. Press O in the diff and expect an arrow to the comments.
   Press Ctrl+B twice and expect the same file and arrow. Close the area, press Ctrl+F and expect no
   arrow. Go to a comment, close the area and open a file with O. Press Backspace in the diff and
   expect the place you came from. Go to a comment, open a file with O and close the area. Press
   Backspace and expect the same.
5. Copy the comments and paste them. Expect the place, code and text of each one.
6. Press Ctrl+H in the area, then drag its edge. Press J and expect the diff at its next change.
   Pick Resize diff in Ctrl+K. Expect the code to follow each time and nothing to be cut off. Make
   the window 600 pixels wide. Expect a file over the diff, and the comments above it. Make the
   window wide again, open a file with a long name and drag the area as narrow as it goes. Expect to
   tell which file it is, also when its header says “Out of date”, “2 left” and that whitespace
   changes are hidden.
7. Press Ctrl+H and Ctrl+L. Expect the focus to go between the diff and the area, and never to the
   files. Tab to the files, press Ctrl+L and expect it in the diff. With a file in the area, expect
   a thin outline around it while the focus is there, and none around the diff. Click a file in the
   list, press Ctrl+L and expect the outline again. Click in the code of the area and expect none.
8. Delete every comment and open the comments with Ctrl+B or their button. Press M and expect
   nothing. Press J and expect the next change, and the area still open. Press M and expect the file
   marked. Click in the empty area and press the down arrow. Expect the code to scroll. Do the same
   with Shift+J, Ctrl+D and G G. Write two comments, click below them and press J and K. Expect an
   outline on a comment, and the diff to stay. Reload, press D on a name and J while the area says
   “Looking…”. Expect the diff to stay and the first row to get a soft fill.
9. Reload and press B. Expect a list of icons at the right edge, with only the comments not dimmed,
   and their name beside it. Press the arrows and expect the other names. Press B, and the same with
   Escape and with a click outside. Expect the list gone each time, and J to go to the next change.
10. Press B and C, also fast after each other, and expect the comments. Search for a word, press D
    on a name and O at a file. Close the area, then press B and F, B and D, and B and O. Expect each
    as it was. Do it with the focus in the area too. Press B, then Ctrl+K, and expect the commands.
11. Press R and then B before the load ends. Expect the list closed after it, and every letter to
    work. Turn Letters off in Settings. Expect B to do nothing, and the list to open from Ctrl+K.

## Compare with another branch

Create a repository with a branch `parent` on `main` that changes two files, and a branch `child` on
that with one more file. Also create an unrelated branch. Check out `child`.

1. Expect a gray icon beside “against main” under the name of the branch. Point at the line and
   expect a tooltip that says that this branch is built on `parent`. Click it and expect the list
   “Compare with”, with `parent` first under “This branch is built on”, then `main`, which is marked
   as current. Expect their numbers of files, and the other branches below them, the newest first,
   without `child`.
2. Type a part of `parent` and press Enter. Expect “Comparing with parent…” in the middle of the
   faded window until the new review is ready. Then expect “against parent” and only the file of
   `child`, without a mark for updated files.
3. Click the line, then press Enter. Expect `main` again. Do it again and expect `parent`, both
   times without an icon. Open the list from Diff view in Ctrl+K too, and close it with Escape.
   Press B and expect nothing.
4. Mark a file as viewed against `parent`. Go to `main` and expect it viewed there too, unless
   `parent` changes it as well. Comment on a file that only `main` shows, then go to `parent`.
   Expect the comment in the list, with “not changed since parent”.
5. Close the sidebar and expect a branch icon beside its button, which opens the list. Go to `main`
   and expect the icon gone. Load newer changes with the sidebar closed and expect the two buttons
   and the file name not to overlap.
6. Restart with `parent` chosen. Expect the review against `parent`. Amend the commit on `parent`,
   delete it, and load again after each. Expect the same review and no notice of changes, with a
   clock beside “against parent”. Expect its tooltip to say what happened and the earlier commit.
7. Merge the old commit of `parent` into `main` and load again. Expect the review against `main`,
   with a notice that says why. Close the notice.
8. Pick a branch that shares no commits with `child`. Expect the review to stay against the same
   branch as before, with a notice.

## Read a file that did not change

Use a branch in a project with files that it leaves alone.

1. Press Ctrl+P and type a part of such a file's name. Expect it under “Not changed”, below the
   changed files that match. Clear the text and expect only changed files, apart from those under
   “Belongs to”.
2. Pick it. Expect it beside the diff from its first line to its last, with “Not changed” in its
   header and no Viewed checkbox. Expect the diff to stay where it is.
3. Select a few lines. Expect no button to comment on them, and Copy to copy them. Select code in
   the diff and then in this file, and expect both to stay marked. Open the View menu, press Escape
   and Ctrl+C, and expect the code of this file. Press Escape here and expect only the code in the
   diff marked.
4. Open another one, then use the arrow. Expect the first file again.
5. Pick a picture that did not change. Expect a message instead of its text.
6. Scroll down in the open file. Edit another file in an editor and load the newer changes. Expect
   the same line at the top and the focus still in the file. Edit the open file and load. Expect it
   with its changes, as any other changed file, and the focus still in it.

## Find where a name is defined and used

Use a TypeScript branch where a changed file calls a function from a file that did not change.

1. Hold Ctrl, or ⌘ on macOS, and point at names in the diff. Expect a line under each name, and none
   under keywords, comments and code in other languages. Click the function. Expect its definition
   and its uses beside the diff, with “Not changed” beside files outside the review, code in the
   colors of the diff, and the diff to stay where it is.
2. Go to a use in a changed file, also one in code that is hidden or in a closed file. Expect the
   diff at that name, with the name marked, and the list still open.
3. Go to the definition. Expect its file in place of the list, at that name. Press Backspace and
   expect the list, with the place you came from as the current row.
4. Press D in the list. Expect it closed and the focus in the diff. Press D again and expect the
   same list, with the row you were at. Click another name, press D and expect that name. Click a
   name, go to another change with J and press D. Expect no list for the name you clicked.
5. Right-click a name and choose Show definition and uses. Expect the name selected and its list.
   Right-click inside a longer selection and expect that selection kept. Run it from Ctrl+K too.
6. Search for a name with Ctrl+F, go through the lines with the arrows and press D on one. Expect
   the name in that line, and Backspace to return to that line of the search.
7. Look up a property of an object. Expect the words “Lagotto cannot tell where this is defined” and
   the places with the same name apart, closed with their number when there are more than 20. Look
   up a member of an enum where it is used. Expect its definition among those places.
8. Look up a name that is imported from a package, and one from a file that the branch deletes.
   Expect “Imported from”, the module, and “where Lagotto finds no definition” for both.
9. Look up a function that only a Vue file uses. Expect “Does not cover 1 file in another language
   that may use it” and not “Not used anywhere else”.
10. Press D on a destructured parameter with one caller outside tests. Expect the definition of the
    supplied name, then “Passed in” with the property, then the local uses. Use Enter to visit each
    row and Backspace to return from an unchanged file. Add a second call and reload the review.
    Expect the parameter and a sentence explaining why Lagotto stopped.
11. Look up a name on a removed line. Expect places from before the change.
12. Click a blank line of Markdown or press D before you click anything. Expect “No name to look up
    here”.
13. Add a function that only another new function uses, and call that one from a function on main.
    Press D on the first. Expect “Called by, step by step” below the uses, with the second function
    marked “New” and the last one “Already on main”. Visit each row with J, K and Enter, and expect
    the diff at the line with the call. Press D on a new function that only a test uses, and on one
    that nothing uses. Expect “Only tests use this.” and “Nothing uses this yet.” first.
14. Select lines inside a function by their numbers and press D. Expect “The function around lines”
    with their numbers, and the definition and uses of that function. Select lines of two functions
    and expect that Lagotto finds no function around them.

## Go through a list

1. Without a list, press N. Expect a message that says how to get one. Press Ctrl+F, search for a
   word that is in several files and press Enter. Press N until it starts again at the first match,
   and Shift+N to go back. Expect the marked row to follow and to stay in view.
2. Press Space at a match in a changed line. Expect the change marked as viewed and the diff to
   stay, also when that finishes the file. Press N and expect the next match. At a match in a line
   that did not change, expect “No change to mark here.” Press J, then Space, and expect the diff to
   go on by itself again. Press Backspace and expect the place from before the first N.
3. Press D on a name that is used in several files, also in one that did not change. Press N to the
   end of the list. Expect the other file in place of the list and then the list again, and “End of
   the list.” at the last row. Close the area and press N. Expect only the list back at its row.
4. Write three comments in two files and open their list. Press N and Shift+N there and in the diff,
   and expect each comment in turn, the keyboard in the diff and no stop at a comment about the
   whole review. Turn Letters off in Settings, and expect Next place in list in Ctrl+K to do the
   same.

## Search the text

Use the same fixture, with a word that is in several files, on added, removed and unchanged lines.

1. Scroll into a file and press Ctrl+F. Expect an empty field beside the diff with the focus, and
   the files still in the tree. Type a word. Expect the lines that hold it below their files, in the
   order of the tree, in the colors of the diff, with green, red and gray numbers, and a count such
   as “13 matches in 2 of 52 files”. Expect the diff to stay where it is, with every file in it.
   Expect a file with 10 matches or more, or one that is closed in the diff, to show only its
   number.
2. Type a capital letter and expect only the matches with that capital. Type something with a dot or
   a bracket and expect just that text.
3. Press Enter and expect the diff at the first match at or after the file you were in, and a count
   such as “7 of 13”. Expect the keyboard in the diff, and Enter and Shift+Enter there to go to the
   matches in turn, round and round, also with Letter keys off. Hold Enter and expect one step.
   Press Enter on a button in the diff and expect only what the button does. Click a line and expect
   it to become the current one. Go to one in a closed file and in a viewed one, and expect the file
   to open.
4. Press Down. Expect the focus on the current line, and Up from the first row to return to the
   field. Press J and K and expect the next and previous line, also with Caps Lock on. Press
   Backspace in the list. Expect the line that you were at before the first match.
5. Press Ctrl+F in the list and expect the field, then again and expect the search closed and the
   focus in the diff. Press Ctrl+F and expect the same search. Press Escape in the field and in the
   list, and expect the same as closing it. Run it from Ctrl+K too. Go to a match deep in a long
   change and close the search. Expect the diff to stay and that change to stay marked, K to go to
   its start and Space to mark it. Do it again, but type other text before you close it. Press
   Ctrl+F, type a word and press Enter at once. Expect the diff at the match, and J, M and Backspace
   to act on it. Do it again with a word that is not there, and expect to stay in the field.
6. Look at the diff while you do this. Expect every match yellow and the current one orange, in
   light and dark, in both layouts, on lines marked as viewed and where a match crosses two code
   colors. Expect no colors once the search is closed.
7. Turn wrapping off and go to a match far to the right in a long line. Expect the line to move
   sideways until you see it. Go to one after the first 1,000 characters of a line, with wrapping on
   and off. Expect to see the button with three dots in orange. Press it and expect the match.
8. Go to matches in rendered Markdown: in bold text, in a table and in the address of a link. Expect
   the text marked, or the whole block when the text does not show the match. Expect the same of an
   SVG image. Search for words that you can read in the first and the last line of a long paragraph
   with one changed line, and in a paragraph beside it. Expect each of them once, at its own line.
9. Select a word in the diff and press Ctrl+F. Expect a search for that word. A selection of several
   lines changes nothing. Go to a match in another file, then press Escape and Ctrl+C. Expect
   nothing to be copied, and Space to mark a change in that file.
10. Search for something absent. Expect “No matches” and the diff as it was.
11. Hide a folder with matches. Expect the count to say how many hidden files match. Press the
    button that shows them in the sidebar and expect the search to stay, with the same match
    current. With the keyboard, hide a file from its menu among the matches. Expect the focus on a
    match.
12. Drag the area as narrow as it goes, in light and dark. Expect to read what you type and to see
    where each line matches. In Electron, expect the lines to reach the edge of the window, with
    room for the window buttons only in the header. Open the comments, then the search, and expect
    “Back to comments”. Drag the file list as wide as it goes. Narrow the window to 660 pixels and
    pick a match. Expect to read the matching line in the diff. Widen the window again and expect
    the file list back at the width you chose. Narrow the window again, drag the edge of the file
    list to the right and widen the window. Expect the new width to stay after a reload. Repeat with
    the arrow keys. From a width of 300 pixels, press Right twice with the window at 660 pixels.
    Widen the window and expect 332 pixels. Drag away and back to the starting point and expect the
    old width.
13. With a screen reader, press Ctrl+F. Expect it to say what the field searches, then the number of
    matches.
14. Search for a word that is in changed lines and in hidden lines of the same file. Expect only the
    changed ones. Open the hidden lines that hold it. Expect them in the list too, in the order of
    the file, and the diff to stay where it is. Go to one with Enter. Hide the lines again and
    expect their matches to go. Repeat in rendered Markdown.
15. In a file with some lines that only changed their indentation, search for a word in one of those
    lines. Expect no match while whitespace changes hide. Show them for that file, and expect the
    old and the new line in the list. Hide them again and expect both to go, and the diff to stay
    where it is. Do the same for all files with Ctrl+K. Go to a match after each switch. In Unified,
    go to one on a removed line below an added one and expect that line to be the orange one.
16. Set the editor command to a program that does not exist and press E. Search for a word with more
    matches than fit and scroll the list to its end. Expect the message below the last match, and
    the diff to stay where it is. Expect the same at the end of the comments and of a file beside
    the diff. Close the message. Scroll the comments to their end, delete one and expect the message
    with Undo not to make the list shorter.

## Group the files

Use the repository from the previous section.

1. With files grouped by kind, scroll into a source file and close another one. Turn Group files by
   kind off in View, as it is in a fresh profile. Expect one tree without group headings, folders
   before files, and the diff in the same order. The line at the top should stay put and the closed
   file should stay closed.
2. Drag from the end of one file into the next and copy. Expect exactly the dragged text.
3. Search for a file and pick a kind. Expect the matches in the same order. Reload and expect the
   diff at the first file in the tree.
4. With the keyboard alone, turn it on again. Expect the groups back and the focus on the button.
   Reload and expect it to still be on.

## Change the layout

In a disposable repository, commit a TypeScript file with 300 lines and a file without a final
newline on main. On a feature branch, replace all 300 lines, change the last line of the other file,
and add, delete and rename a file. Include tabs and Unicode. Change a picture and a Markdown file.

1. Open View, below the file list. Expect Automatic picked, with the layout it chose beside it. Make
   the window wider until the diff shows two columns. Expect at least 80 characters in each.
2. Drag the edge of the sidebar until the columns are too narrow and pause. Expect no change until
   you let go, then exactly one. Resize the window past the limit and expect the same once it stops.
3. Scroll far into the rewritten file, also to where a line is half hidden, and pick each layout.
   Expect the line at the top to stay put and a selection in that file to clear. Going back shows
   the same line. A selection in rendered Markdown or in an added file should stay. Repeat in
   rendered Markdown and at the last file.
4. Pick Unified. Expect all removed lines before the added ones, and the note about the missing
   final newline below each version. Drag from an added line across several pages, from a removed
   line, and from an unchanged line past both. Repeat backwards. Expect exactly the lines of one
   version.
5. Expect the added and the deleted file in one full-width column in both layouts, and Markdown and
   pictures as before. Repeat in light and dark.
6. Reload and expect the layout you picked. Pick another with Ctrl+K, and with the keyboard alone
   from the View button.

## Wrap long lines

In a disposable repository, commit a TypeScript file with 300 lines on main, every fifth over 200
characters, and rewrite it on a feature branch. Give it a line that starts with tabs, one with
Unicode, one indented by 70 spaces, an empty line, a long link and a word of 300 characters.

1. Expect long lines to continue on the next row, two characters further in than their line, with a
   number on the first row only. Expect breaks between words, and a split only in the long word,
   which starts beside its indentation. Side by side, both versions of a line start level. The
   deeply indented line leaves half the column for its continued rows, and has text beside its
   number in the narrowest window too. Change `+12345` to `-12345` after four spaces. Open search
   beside the two columns and narrow the window until the numbers wrap. Expect both signs and all
   five digits on each side. Repeat with a tab followed by a space, a space followed by a tab and
   two tabs, at tab widths of 2, 4 and 8. Check Unified too. Repeat in light and dark. After 70
   spaces, drag from one visible space before `+` through `4`. Expect one space and `+1234` on the
   clipboard after copying.
2. Drag from the middle of one wrapped line to the middle of another, and backwards, on both sides
   and in Unified. Copy and expect the exact text, with its tabs and without added breaks or spaces.
3. Scroll until the second row of a wrapped line is at the top. Drag the edge of the sidebar slowly,
   resize the window, pick each layout and turn Wrap long lines off and on. Expect that line to stay
   at the top the whole time, also after a jump to the last file and back. Then go from the
   narrowest window to the widest in one step, once at rest and once while scrolling. Repeat it at
   rest in the middle of a new last file of 80 lines with 500 characters each. The wider review ends
   above the old place, but expect the same line at the top. Scroll up from the middle of a long
   file and expect the lines to move evenly, without a flash.
4. Turn Wrap long lines off in the View menu. Expect Shift with the wheel to scroll sideways, and a
   selection to stay. Press Ctrl+C and expect the selected code. Turn it on with Ctrl+K. Reload
   after each and expect the same choice.
5. Commit a line of a million characters. Expect a button with three dots after the first 1,000.
   Press it with wrapping on and off, and expect the whole line in under a second.

## Collapse the sidebar

Use the repository from Wrap long lines, with a few more files. Repeat in light and dark.

1. Scroll until the second row of a wrapped line is at the top. Close and open the sidebar with
   Ctrl+Shift+B, Ctrl+K and by dragging its edge to the left. Expect that line to stay at the top
   each time. While it is closed, expect a button that opens it at the start of the header at the
   top, which alone leaves room for it. Expect no such button while it is open.
2. Drag the edge far to the left and back before you let go. Expect the sidebar to go and come back.
   Let go while it is gone, open it and expect the width from before the drag.
3. Close the sidebar with Ctrl+Shift+B and rest on the button. Expect the branch, its base and Ctrl,
   Shift and B. Filter by kind with Ctrl+K. Expect a dot, and a count such as “2 of 12 files shown”.
   Filter until no file matches and expect the button to stay. Run Show all files with Ctrl+K and
   expect every file.
4. Close the sidebar and press Ctrl+F. Expect the text search beside the diff with the focus in its
   field, and the sidebar still closed. Press Ctrl+F again to close the search, go to a file far
   down with Shift+J, open the sidebar and expect the tree at that file, with its closed folders
   still closed. Scroll the tree away, close and open the sidebar and expect the same.
5. Tab to the tree and press Ctrl+Shift+B. Expect the focus on the button, and Space to press it.
   Repeat with Ctrl+K. Open the sidebar with the button and press Space. Expect the current change
   marked as viewed.
6. Reload with the sidebar closed. Expect it closed. Make the window 600 pixels wide and expect the
   button to work there too. Expect a long path to shorten beside it. With two changed files four
   folders deep and another one in each folder above them, make the window 700 pixels high, go to
   the first of the two with Shift+J and open the sidebar. Expect the whole row of the current file.
   Scroll the tree to the other one, click it and expect the review at it. Make the window much
   lower and then much higher, each in one step, and expect the whole row each time. Select the
   other file too, press Escape and expect the whole row that has the outline.
7. In Electron, close the sidebar, also with another base chosen. Drag the window by the empty part
   of the header at the top, and with no matching file by the empty page. Click the file name and
   expect the file to close. Click the button and the window buttons, and expect each to work. Edit
   a file, wait for the orange button and click it with a real mouse. Expect the changes. Repeat
   with no matching file.

## Collapse and expand all

Use a repository with a lock file, a Markdown file and folders inside folders.

1. Scroll to the middle of a file. Run Collapse all files and Expand all files from the View menu
   and with Ctrl+K. Expect the same file marked as the current one each time. Expect its header at
   the top after collapsing, or as high as the review is long. Expect it not to move while the files
   above it load.
2. Click a file header further down, then run both. Expect that header to stay where it is, or as
   near as the review allows.
3. Expect Expand all files to open the lock file and viewed files too, and viewed files to keep
   their mark. Expect each command dimmed while it would do nothing, and both dimmed when no file
   matches a filter.
4. Filter to a few files, collapse all and clear the filter. Expect the other files as they were.
5. Right-click a folder and run Collapse all folders. Expect only the outermost folders, with the
   one that holds the current file marked. Open one and expect the folders inside it closed. Run it
   again and expect it closed, then Expand all folders and expect every folder open. Expect each
   command dimmed while it would do nothing. Repeat with Ctrl+K, and grouped by kind, where the
   headings stay as they are when collapsing.
6. Run them during a filter, then clear it. Expect the folders as they were before.
7. In the combined fixture of [the large review](large-review.md), run both commands for files. Then
   use a review with 2,000 folders. Expect each to take under 200 ms.

## Use the command menu

Use the repository from the previous sections.

1. Press Ctrl+K, or ⌘K on macOS. Expect the page to blur, the focus in the search field, the first
   row highlighted, and commands only. Press Escape, then open the menu again and click outside it.
   Expect it to close both times. Expect it to fade in and out with its rows in place. No icon or
   text should move during a fade, also in a window with an odd width.
2. Run Go to file…. Expect the changed files, and the commands again after Backspace. Hold Enter on
   Go to file… and on Current file…. Expect the list to open and stay, with nothing picked until the
   next press. Hold the down arrow and expect the highlight to move on.
3. Expect nine rows under Find, Review, View and App without scrolling. Pick a filter, put a file in
   the queue and expect the same rows in the same places. Open Filter and group files… with the
   keyboard and expect the kinds, and Backspace among the key hints. Press Backspace and expect the
   first list. Open each of the other lists. Expect Current file… to name the file in the diff, and
   to be dimmed when no file matches the filter.
4. Type `kind docs`. Expect the choice itself, without opening its list first. Open Current file…,
   type `add to queue` and press Enter. Expect the file in the queue, and not viewed. Open Current
   file… again, type `empty queue` and press Enter. Expect “No matching commands.” and no change.
5. Type `word wrap`, `split view` and `prefrences`. Expect Wrap long lines, Side by side and
   Settings first. Type `next hunk` and expect Next change with its key. Press Enter and expect the
   review at that change.
6. Open the menu, type `zoom` and press Enter. Expect Settings with the focus on Text size. Do the
   same with Font, Tab width, Syntax theme and Hide files, each by a word of your own.
7. Type something that matches nothing. Expect “No matching commands.” and the key hints to stay at
   the bottom. With a few comments written, type `all comments` and press Enter. Expect the list of
   comments and none deleted. Type `delete` and expect Delete all comments first.
8. Close the menu and rest the pointer where its list shows. Press Ctrl+K and expect the first row
   highlighted. Type `file` and press the down arrow until the list scrolls. Expect the highlight to
   go one row at a time. Move the pointer a little and expect the row under it highlighted. Turn the
   wheel and expect the highlight to follow the pointer. Click a row without moving and expect it to
   run. Repeat with Ctrl+P.

## Go to a file

Use the repository from the previous section, with a closed lock file. Repeat in light and dark.

1. Press Ctrl+P, or ⌘P on macOS. Expect the files in the order of the tree, below the last files and
   those that belong to the current one. Expect the current one marked. Type the first letters of
   the words in a file name, such as `cm` for CommandMenu.ts, then a piece of a folder and a name.
   Expect the file at the top or close to it, with the letters that matched in bold. Type two parts
   in any order. Find guide.md by its old name.
2. Press Enter. Expect the dialog to close, the diff at that file and the focus in the diff, so that
   Shift+J goes on from there. Press Ctrl+P and Enter and expect the file you came from. Repeat and
   expect the other one again.
3. Hide a folder, then go to a file in it. Expect it marked Hidden, and shown beside the others.
   Start from the search field, with a search that leaves out the file. Expect it marked Hidden, and
   the search gone once you go there. Pick a kind, then go to a file of another kind. Expect that
   file beside the ones of the kind, until you change the filter.
4. Go to the lock file and expect it to stay closed. Close the sidebar and go to another file.
5. Go to a file whose test did not change, then press Ctrl+P. Expect the last two files on top, and
   below them “Belongs to” with the file, its test marked “Not changed” and its style sheet. Pick
   the test and expect it beside the diff. Go to a changed test and expect its code there. Go to a
   file that has neither and expect no such heading. Type a letter and expect it gone.
6. Press Ctrl+K, then Ctrl+P and Ctrl+K. Expect the dialog to switch each time. Press the key of the
   list that shows and expect it to close.
7. In the combined fixture of [the large review](large-review.md), type a file name. Expect each
   letter to show within 100 ms.

## Click the logo

1. Click the logo. Expect the dog to dip its head, sniff twice and come back up in under a second,
   with nothing around the logo moving. Click again during the sniff and expect it to finish without
   starting over. Click once it is done and expect a new sniff.
2. Go to another branch that takes a second to open. Expect the dog beside “Opening” to look around
   and sniff until the branch is there, without a movement that repeats. Do the same with another
   base.
3. Emulate `prefers-reduced-motion: reduce` and click. Expect the logo to stay still. Turn the
   setting off and expect no late sniff. With the setting on, go to another branch and expect the
   dog beside “Opening” to stay still too.
4. In Electron, drag the window by the empty space right of the branch name and by the line below
   it. Expect the window to move.

## Use the hotkeys

Read Ctrl as ⌘ on macOS.

1. Press Shift+J and Shift+K. Expect the next and previous file in the tree and the diff, no further
   than the first and last file. Search for a file, leave the field and expect Shift+J and Shift+K
   to visit only the matches. Expect a generated file to stay closed, also when picked in the tree
   or with Ctrl+P. Turn on Caps Lock and expect Shift+J and Shift+K to work the same. Click in the
   code first, then after a click on a file header, and expect no outline around either. Tab to the
   diff and expect no outline there either, also after Shift+J. Add two files to the queue, go to
   the last of them and press Shift+J. Expect to stay, with “End of queue” and Shift+J again for
   Files at the bottom of the diff for some seconds. Press Shift+J again and expect the first of
   Files. Press Shift+K twice and expect the same on the way back, with “Start of Files”. Expect J,
   K, M and Space to go on without a stop. Read down a file, press Shift+J twice, then Backspace
   twice, and expect the line you were at. Read down a file, hold Shift+J past several files, then
   press Backspace once, and expect the line you were at. Press Shift+M and P and expect nothing.
2. Press Ctrl+F. Expect the search beside the diff, with the focus in its field and its text
   selected. Type j, k, n and p and expect them in the field. Press / in the diff, in the tree and
   in the area beside it. Expect the focus in the field that filters the files each time, with its
   text selected, and / to type itself there. Expect the field to show the key only while it is
   empty and without the focus. Close the sidebar and press /. Expect it open, with the focus in the
   field. Make the window 600 pixels wide with a search open and press /. Expect the files in place
   of the search. Expect / to work on a keyboard that needs Shift for it.
3. Press Ctrl+K and open Hotkeys…. Expect every hotkey listed. Type `next` and expect Next change,
   Next file and Focus right, then clear the field and press Backspace for the first list. Press
   Ctrl+F there and expect no change behind the menu. Press J with Filter files open and expect
   nothing to happen. Press Ctrl+P there and expect the files. Do the same with Ctrl+K and with
   Ctrl+F, and with the View menu open.
4. Run each hotkey from Hotkeys… with Enter and expect what its key does. Expect Copy selection
   dimmed while nothing is selected. Select a word and run Search text in changes. Expect the word
   selected in the field beside the diff, with the focus there. Type another word, run it again and
   expect that word to stay.
5. Press J to a change, then Ctrl+D and Ctrl+U. Expect the diff to move half a page, and the same
   change highlighted while a part of it is on screen. Press Ctrl+D until it is gone and expect the
   first change on screen. Press Shift+G and expect the real end of a long review, and Backspace to
   go back to the line you were at. Do the same with G G. Press G once, then M, and expect nothing.
   Press G and D and expect the definition. Press J to a change near the bottom, then Z Z. Expect
   the change in the middle, and the next J to scroll only if it has to. Press Z once, then M, and
   expect nothing. Do it at a match of a search, also with the keyboard in the list, and expect that
   line in the middle. Do it at the first change and expect the start of the review, and at a change
   longer than the screen and expect its start near the top. Go to a comment, a match and a file
   with the keyboard and press the keys for half a page and for an end. Expect them to move through
   that list. Click a file in the tree and press Ctrl+D. Expect the diff to move. On macOS, expect
   Ctrl and not ⌘ for half a page.
6. Scroll into a file and press ?. Expect a picture of the keyboard, with what each key does alone,
   with Shift and with Ctrl. Press some of the keys on it and expect them to do that once it is
   closed. Press Escape, and expect the same line and the keys to work at once. Press ? twice and
   expect the same. Type ? in the search field and expect the character. Make the window 800 by 500
   pixels and expect to reach every key by scrolling. Turn Letter keys off, run Hotkeys on a
   keyboard from Ctrl+K and expect no letter to say something without Ctrl.

## Open a file in an editor

Use the fixture. Commit a file on the branch, give one a name with spaces and `$(touch pwned)`, and
delete one. Write a script outside the repository that adds its arguments to a file, one on each
line, and then waits for ten minutes.

1. Press E. Expect Settings on the Diff page, with the focus on Editor command. Type
   `sh -c "nvim {file}"` and expect to read why it cannot work. Close Settings, press E and expect
   to be back at the field.
2. Fill in the path of the script, `+{line} {file}`. Press J, then E. Expect the full path and the
   line of that change. Select lines further down and press E. Expect the first selected line. Do
   the same on a removed line and expect the line that is now in its place. Right-click the
   selection, run Open in editor and expect the same line.
3. Run Open in editor with Ctrl+K, and from the right-click menu of another file in the tree. Expect
   the first change of that file, and the review to stay where it is. Search the text, go to a match
   and expect E to open its line. Go to one on a removed line and expect the line that is now in its
   place. Open the file with the odd name. Expect its name in one piece, and no file named pwned.
4. Go to the deleted file. Expect the command dimmed in both menus. Press E and expect to read why.
5. Change the command to a program that does not exist. Press E and expect a message that names it.
   Close it.
6. Close Lagotto. Expect the script to go on.
7. Use the command of an editor you have. Expect it at the line, also when it is a terminal.

## Go from change to change

Use a branch with rendered Markdown, a changed picture, a renamed file, a closed file and a source
file longer than 100 lines with several changes. Repeat in both layouts.

1. Press J until it stops. Expect no scroll while the next change is on screen with eight lines
   above and below it, or the start of its file or the end of the review. Otherwise expect a scroll
   that goes just that far. Expect a change longer than the screen near the top, with three lines
   above it. Expect a thin gray frame around all of the change, across both columns, bold line
   numbers, and nothing else to change or move. Expect J to pass the closed and the renamed file, to
   visit each changed part of the Markdown, and to stop once at the picture. Press K back to the
   first change and expect the same stops, with eight lines above each change or the start of its
   file when that is closer. Do the same with a short window, and expect all of a change that fits
   in it.
2. Change every third line over more than 30 rows. Expect one more stop about every 30 rows. Rewrite
   40 lines in a row and expect a single stop. Rewrite 150 lines in a row and scroll through them.
   Expect the sides of the frame all the way, and its top and bottom only at the ends of the change.
   Go to a new file at the start of the review and to one at its end. Expect all four sides.
3. Press J and scroll on by hand, a little at a time. Expect the frame to stay on the change while
   half of it is on screen, and then to go to the next one in view. Scroll back and expect the frame
   to stay there for as long. Do it with a change longer than the screen, and expect the frame to
   stay while the change fills half of the screen. Scroll to the end of a file with a change of the
   next file in view, also with Shift+G. Expect the frame on a change that you can see, its file
   marked in the list, and Space to mark that change. Press U and expect the frame back on it. Press
   J and expect the change after the marked one. Scroll again, press K and expect the change before
   the marked one. Scroll into the middle of a long change, press K and expect its start. Show the
   whole of a file whose first change is below the bottom of the window. At its top, press J and
   expect that change. Press Space at the first of three changes that fit on the screen, then scroll
   up until all three show. Expect the mark on the second one, and J to go to the third.
4. Stop at a change, then switch layout, wrap long lines and resize the window. Expect the same
   change to stay at its place, still marked, with the frame at its first and last line. Write a
   comment on it and expect the frame to end above the comment. Close its file and open it again.
   Expect the first change of the file marked, and J to go to its second.
5. Slow the page down with the developer tools and press J ten times quickly in code. Expect to end
   ten changes further on, and scrolling by hand on the way to win over the jump.
6. Drag over some code and press J. Expect the selection gone and one change in a frame. Expect the
   same with K, Shift+J and Shift+K.
7. Press J twice while a Markdown file still loads. Expect its first change.
8. Hold J, then K, in a review with many changes. Expect one step after another, the marked file in
   the list to follow, and no more steps once you let go, also with the page slowed down. Do the
   same with Shift+J, Shift+K, Ctrl+D and Ctrl+U, and with N and Shift+N after a search. With files
   in the queue, hold Shift+J and expect a stop at the end of the queue until you press it again.
   Hold N at the end of a list of comments and expect a steady notice. Hold M and expect one file
   marked.
9. With a screen reader on, press J. Expect it to say the file and the line, and “removed line”
   where lines are only removed.

## Mark files as viewed

Use the repository from Go from change to change, with a pure rename and a changed picture. Start
the browser and Electron with the same empty `XDG_DATA_HOME`.

1. Press M. Expect the file to leave the diff and the tree, the next one at the top, and a closed
   Done below Files that counts one. Open Done and click the file. Expect it alone in the diff,
   open, with “Viewed” in its header and a check mark on its row, and a bar “Showing 1 file from
   Done” with a cross. Press Space, and expect the file that you came from and the mark still there.
   Do it again with Escape, the cross, Shift+J and Shift+K, and after picking the file with Ctrl+P.
   Go from it to another file and expect it to leave the diff. Go to it again, press M and expect it
   back in its folder, in the full diff, without its mark. Expect the same from its right-click
   menu. Hold M and expect one file marked. Press M until every file is viewed. Expect the review to
   go on in the order of the tree, the bottom of the sidebar to count along, and the diff to say
   that nothing is left to view. Two files with the same name should show their folders in Done,
   also while only one of them is there. Mark a few lines of a file, then the whole file with M, and
   take that mark back. Expect the lines still marked, also after a reload. Mark the file again,
   change another file, load with R and take the mark back. Expect the same lines.
2. Mark a file in the middle of the screen from its right-click menu. Expect it to leave without a
   scroll and the next file to be the current one, filled in the tree. When that one is off screen,
   expect the first M to go there and the next one to mark it. Do the same with the last file, and
   expect the one above it to be the current one. Scroll and expect the current file to follow.
3. Make the last three files short enough to fit on the screen together. Scroll slowly to the end
   and expect each of them to become the current file in turn, the last one at the end, with the
   marked change in it. Scroll back up and expect the same in the other order. Go to the end with
   End, Shift+G and Ctrl+D, also when you are there already with another file marked, and expect the
   last file marked. Show the whole of that file from Ctrl+K and expect it to stay marked. Reload at
   the end and expect the same file marked. Scroll to the end and click in a file that does not
   reach the top. Press M and expect that file marked.
4. Click a file header, a row in the tree and the View button, closing its menu, and press M after
   each. Expect the file marked. Do the same with Space on a closed file. Reach a header with Tab
   and expect Space to press it instead. Type a space and a v in the search field and in the command
   menu. Press Ctrl+F, type “viewed” and expect the word there and no file marked.
5. Pick a kind, then press M at its last file. Expect to go on at its first file that is not viewed.
   The count still covers every file, and Done only those of the kind. Mark a file from its
   right-click menu and with Ctrl+K. Close a folder while the filter is on, press M and expect it to
   stay closed. Search for the name of a viewed file. Expect to find it open under Done, and in the
   diff. Click it, clear the search with Escape and expect that file alone. Do it again with the
   cross in the field, with Backspace and, while a filter hides other files, with Show all. Then
   search for a file that is not viewed, click it, clear the search and expect to stay there. Go
   back to the viewed file, hide another one and expect it to stay. Search for text in it, go to the
   match and expect that file alone.
6. Reload both windows and expect the same marks, with the viewed files in a closed Done. Mark one
   file in each window, reload both and expect both marks. Open another worktree on the same branch
   and expect them there too. Switch to another branch and expect none.
7. Edit a changed line of a viewed file and reload. Expect the file open, without its mark, and
   first in the queue, with “Changed since viewed” in its header and arrows on its row. Undo the
   edit, reload and expect the mark back. Merge a base that adds lines far above the change and
   expect the mark to stay.
8. Cut the end off the file in `lagotto/viewed` and reload. Expect the review with no marks and a
   message that names the file. Mark a file and expect the message gone. Set `version` in the file
   to 1000, reload, mark a file and expect the saved file unchanged.

## Mark changes and lines as viewed

Go on with the same repository, in Unified. Do the first three steps in Side by side too.

1. Press Space until every file is viewed. Expect each change to turn quiet and the next one to
   become current, the last change of a file to finish it and the review to go on in the next file.
   Expect to see the last change of each file turn quiet before the file closes, also in the last
   file of the review, in a rendered Markdown file and with one file at a time. Until then, expect
   the file in its place in the list with a check, and “Viewed” in its header. Expect a closed file
   and a pure rename marked as a whole, and never an open file with changes. Expect the marked
   change to stay on screen for as long as all of the next one fits below it, with three lines after
   it or the end of the review. Expect no scroll while all of the next change is on screen with
   three lines below it, and otherwise the marked one near the top. Scroll to the end of a change
   longer than the screen and press Space. Expect a scroll that ends three lines below the next
   change, with the end of the marked one still on screen. Expect the next change near the top
   instead when it does not fit, or when fewer than three marked lines would be left. Do the same
   with a short window, with wrapped lines, in a rendered Markdown file, after a click on the edge
   of a change and with only the last lines of a long change left to mark. Press C right after a
   scroll like that and expect both changes to stay. After Space, make the window lower or change
   the layout, and expect the current change on screen. The file header and the tree say how many
   lines are left. Hold Space and expect one change marked. Press Shift+J to a file of which the
   first change is viewed, then Space. Expect that mark to stay. Press K to a viewed change. Expect
   its code and numbers gray in the same frame and its bar faded, also while you point at its edge,
   in light and dark. Press Space. Expect its colors back and its mark gone, and both undone after
   another press. Click a viewed Markdown file, a picture and a binary file under Done. Expect the
   current block, picture or text gray, but easy to find. Expect Shift+Space to mark nothing. Press
   Space at the end, with every file viewed, and expect nothing to change. Take one mark back with
   M, reload at a viewed file and press Space. Expect the review to go to the file that is left, and
   no mark gone. Do the same after Shift+K and after a scroll.
2. Select code from the middle of one change to the middle of the next. Expect a gray check in a
   solid box at the right edge, over the code of a long line that reaches it, in light and dark.
   Point at it and expect “Mark selected lines as viewed”. Press Space and expect those lines quiet,
   the rest as before and the next line of that change selected. Press Space until the change is
   viewed, and expect the next change in its frame with nothing selected. Do the same with the check
   instead of Space. Press Escape and expect nothing selected. With files selected too, expect the
   first Escape to keep them and the second to clear them. Select viewed lines and expect the button
   to take the marks back. Press Space on viewed lines twice, and expect the marks gone, then back.
   Select upwards, within one line, over unchanged lines only and from one file into the next. With
   only unchanged lines selected, expect Space to mark nothing and M to mark the file. Side by side,
   select a changed line in one version and press Space. Expect the line beside it in the other
   version to stay as it was. Mark a few lines in the middle of a long change and press Escape.
   Press K twice and expect the frame around the viewed lines alone, and then around what is left
   above. Press J, then Space. Expect the marks gone and one frame around the whole change. Mark the
   lines again, press Escape, K twice and then Space twice. Expect the part above marked, then the
   one below. Press U and expect only the last mark gone. Do the same with wrapped lines.
3. Right-click a selection and mark it from the menu. Copy a selection and expect one version only.
4. Expect nothing to cover a line number, also on viewed lines. Expect a bar between the number and
   the code of each changed line, and a bar in the same place in a rendered document. Point at the
   bar, left of the number, or at the empty space beside lines that only one version has. Expect the
   whole change to light up in both versions, with the unchanged lines between its parts. Point at a
   number and expect only its line to light up. Click the edge and expect the frame there, the
   colors of the change as before, nothing selected and the two buttons at its first line. Expect
   “Mark change as viewed” on the check. Scroll, and expect the buttons to stay with the change for
   as long as it is the current one and some of it is on screen. A change of layout can take them
   away. Expect them gone after Escape, J, C, Space and a click in the code. With files selected
   too, expect the first Escape to keep them. Click the edge of a viewed change and press the check,
   and expect the mark gone. Do the same with Space. In a viewed file, expect that to leave only
   this change. Ctrl+click the edge and copy. Expect the new version, or the old one when the change
   only removes lines. Drag the sidebar by its own edge and expect that to work as before.
5. Click a line number and expect the whole line selected, also a blank one. Click it again and
   expect nothing selected. Select it, then drag from it and expect the lines on the way selected.
   Click another with Shift and expect every line between, also upwards. Drag down the numbers,
   scroll on and drag further. In Unified, expect the removed and the added lines on the way
   selected, and only the new lines in a copy of both. Side by side, expect only the version whose
   numbers you clicked. Right-click a selected number and expect the menu of the selection. Click in
   the code and expect the selection gone. Ctrl+click the edge of a change that is longer than the
   screen, scroll to its end and expect it selected there too. With nothing selected, press J and
   then Shift+↓. Expect the first line of that change that is not viewed selected. Press Shift+↓
   into the next file and Shift+↑ back past the first line, and expect the line that moves to stay
   in sight. Press C, close the box and press Space, and expect both to use those lines. Drag up
   over some lines of code and press Shift+↑. Expect one more line at the top. Ctrl+click the edge
   of a change side by side, press Shift+↓ and expect the old version still selected. Scroll to
   where nothing changed, press Escape and Shift+↓, and expect the first line on screen.
6. Select a line by its number. Hold Ctrl, or ⌘ on macOS, and click a number in another file and the
   colored edge of a change. Expect all of them selected. Ctrl+click an unchanged line inside the
   change and expect it gone from both versions. Side by side, Ctrl+click a changed line and expect
   the line beside it to stay selected. Ctrl+click the edge and expect the change whole again, and
   once more to take it out. Hold Ctrl and drag down the numbers, and expect those lines added. Add
   a change in a rendered Markdown file. Copy and expect the parts in the order on screen, each line
   once. Press Space and expect only the selected changes quiet. Click a number without Ctrl and
   expect just that line. Select two lines and Ctrl+click in the code, and expect them to stay. Side
   by side, select a line and click an empty number cell below with Shift. Expect every line between
   selected. On macOS, expect Ctrl+click to open the menu.
7. Side by side, press J to a change with old and new lines, and then V. Expect its first new line
   selected. Press J and K, then ↓ and ↑, and expect one line selected each time, still in sight.
   Press Space. Expect a quiet line and the next line selected. Press Space until the last new line,
   and expect the first old line selected next. Press H and L, and expect the line beside it. Press
   J past the end of the change, and expect the frame on the next change once the line is in it.
   Press V, and expect nothing selected. Press J, and expect to go to a change again. Do the same
   with Escape in place of the second V. Hold V, and expect one line to stay selected. Press V, J,
   Shift+V and J twice, and expect three lines selected from the one where you were. Press K, and
   expect two. Press Space, and expect both lines quiet, nothing selected and the frame on the rest
   of the change. Do the same with V, Shift+J and J, and with Shift+↓ and J, and expect the same.
   Press J, and expect to go to the next change. Press Shift+V twice, and expect nothing selected.
   Repeat the first steps after a click on a line number and with the keyboard in the file list. In
   Unified, press V at a change and J down to its end. Expect every row on the way, first the
   removed and then the added ones, and H and L to do nothing. Press Shift+J from a removed line to
   an added one, and expect both selected. In a new file that is longer than the screen, press V and
   Shift+PageDown. Expect the selection to end at the last line that is all on screen, and nothing
   to scroll. Press Space, and expect nothing selected and the next line near the top. Press V, skip
   a line with J, mark the rest of the change and expect the review to go on, with the skipped line
   as before. Press V on that change and expect the skipped line. Press G and then V, and expect
   nothing. Turn letters off, and expect the arrows to work the same. With a change of a rendered
   Markdown file in its frame, expect V to select nothing.
8. Scroll until the current change is off screen, still in its file. Press Space and expect either a
   change that is on screen marked, or the review to go to the change without a mark. Select half a
   change by its numbers, scroll it off screen and press Space. Expect it marked, and the review
   back at the rest of that change.
9. Do the second step in a rendered Markdown file. Click the colored edge of a change there and
   expect the frame and the buttons. Ctrl+click it and expect all its blocks selected. Copy and
   expect the new text without the removed words. Select a viewed block and expect its text quieter
   than that of one that is not viewed.
10. In a file with only three equal changes, view one, add a line above them and reload. Expect no
    mark, because it is not certain which of them you viewed, and the header to say that the file
    changed. Repeat with a different change above and below the three and expect the mark to stay.
    Edit the viewed change, reload and expect it without its mark. Mark lines in one window and
    other lines of that file in another, reload both and expect both marks.
11. Change only the mode of a viewed file and reload. Expect its lines quiet and the file not
    viewed. Press Space and expect it viewed. Rename three files with `git mv`: a viewed one, one
    viewed in part and one in the queue. Reload and expect the first at the top of the queue with
    its lines quiet and nothing left to read, the second with its marks, and the third still in the
    queue. View the first and reload. Expect it viewed.

12. Mark the only change of a file with Space and quickly do something else before the file closes.
    After J or Shift+J, expect the next file. After M, expect the mark gone. After C, expect the
    comment at the change you marked. After a letter that does nothing, Escape or a short scroll,
    expect the file to stay open, and another Space to go on. Click a file in the list and expect to
    stay there. Click in the next file, on its code and on its header, and expect nothing to move
    under the pointer. After each of them, wait and expect no jump. Reload right after Space and
    expect the file viewed. Go quickly through several small files with Space alone. Expect each
    press to mark a change or go on at once, and no change marked that was not on screen before the
    press. Expect the same when a press comes just after the file closed. Do the first of these in
    the area beside the diff too, and expect its file to close after the same pause, and the diff to
    stay where it is when it shows another file.

## Choose what to review first

Use the repository and the data folder from Mark files as viewed, with no marks. Do the first three
steps with the keyboard alone, then again with the pointer alone, from the header of a file and from
its right-click menu.

1. With the pointer, use the button that shows on a row. Press Q on three files. Expect a Queue list
   above Files with them in that order, and the review to go on to the next file in Files each time.
   Expect the diff in the same order. Click a file in Files with Q pressed at almost the same
   moment, and expect that file in the queue, not the one before it. Put it back.
2. Go to the first file in the queue and press Shift+Q. Expect it last there, with a clock, and the
   next one at the top of the diff. Press Shift+Q on the last file in the queue and on one in Files.
   Expect nothing to happen. Press Q on a file in the queue and expect it back in its folder, still
   at the top.
3. Go to a file in Files and press M. Expect the next file in Files. Go to one in the queue and
   press M. Expect the first one left there. Mark the last change of a file in each list with Space
   and expect the same. View the last file in Files with M and expect the first file in the queue.
   Put one back in Files from its right-click menu, which should say “Move back to Files” and show
   Q. Mark a file in Files as viewed from its menu and press Q. Expect the file that took its place
   on screen in the queue. View the rest of the queue and expect the list to go and the review to go
   on in Files.
4. Scroll into a file, then add a file above it to the queue from its right-click menu. Expect the
   code on screen to stay. Open a viewed file from Done and press Q. Expect it last in the queue,
   without its mark.
5. Reload, restart, and open another worktree on the same branch. Expect the same files in the
   queue, in the same order and with their clocks. Add a file in each of two windows, reload both
   and expect both.
6. Edit a file that waits in the queue and reload. Expect it at the same place. Edit a viewed file
   and reload, press Q on it and reload again. Expect it to stay in Files. View two files, edit two
   lines of each and reload. View one change of the first and reload. Expect both still first in the
   queue, in the same order.
7. Search, and pick a kind. Expect the queue to keep its order and show only the files that match.
8. Make `lagotto/viewed` read-only and press Q. Expect a message. Make it writable, press Q on
   another file, reload and expect both files in the queue. Make it read-only and press Q on one of
   them. Make it writable, clear the rest and reload. Expect that file in Done.

## Drag files

Use a review with more files than fit in the sidebar, with no marks. Repeat with a dark theme.

1. Press on a file in Files and move a little. Expect it to follow the pointer as the same row with
   a shadow, a Queue heading above Files, and a Done heading below the list or at the bottom. Move
   up to the queue. Expect a place to open below its heading, and “Queue” on the row. Drop it and
   expect it there, the rows below it to stay, and the diff where it was. Click a file and expect it
   to open as before.
2. Drag two more files into the queue, one to the top and one between. Expect the others to make
   room where it lands, and no jump when it does. Drag the first one to the end, and to where it
   was. Move the last one a third of a row down and expect it to stay. Drop one and drag another at
   once. Expect both to move.
3. Hold a file near the bottom edge and then the top edge. Expect the list to scroll, faster closer
   to the edge, and the wheel to work too. Press Escape and expect the file to go back. Let go of a
   file over the diff and expect the same. Open a long Done list, scroll down and drag a file.
   Expect Queue and Files headings at the top, one below the other, and the list to stay in place
   after a drop on each.
4. Drag a file from the queue over Files. Expect the Files heading to light up and the file in its
   folder. Drag one to Done, press Undo and expect it at its place in the queue. Drag a viewed file
   from Done to the queue. Expect it there without its mark. View one change of a file and drag it.
   Expect no Done heading. Put every file in the queue and drag one. Expect Files between Queue and
   Done.
5. Select three files and drag one of them. Expect their number on it, and all three in the queue,
   in the order of the tree. Do it with one of them begun, hold them over Done and expect one less.
   Drag a folder and expect all its files.
6. Go to a file in the queue and press Ctrl+Shift+Down and Ctrl+Shift+Up. Expect it to move, and a
   screen reader to say its place, such as “2 of 5 in queue”.
7. Search or pick a kind, drag a file in the queue and clear the filter. Expect it before the same
   file.
8. Turn on reduced motion and drag. Expect the rows to make room at once.
9. Reload and expect the same order.
10. Put three files in the queue and close Files. Drag each of the three onto the Files heading.
    Expect it to say “Files” and to land there, not in Done. Clear the rest, open Done, scroll it a
    little and drag a file in it. Expect Queue, Files and Done below each other at the top, each
    once and none outside the list. Scroll with the wheel during the drag and expect the same.
11. Open a file far down in Files and drag it to the queue. Expect the list to stay where it is.

## Clear the rest

Go on with the same repository and data folder. Do the first three steps with the pointer, then
again from Ctrl+K.

1. Put two files in the queue, view one, and view one change of a file with several. Point at the
   icon on the Files heading and expect “Clear the rest” with the number of files. Click it. Expect
   the file viewed in part alone in Files, and the others in Done, which counts viewed files and
   files not read apart. The count at the bottom of the sidebar says both too. Undo, double-click
   the icon and expect that to count once.
2. Press Undo above that count. Expect every file back in its folder. Clear again, press Q on a file
   and expect Undo gone. Put a rendered Markdown file and a short file in the queue, view one change
   of a file near the end of Files and make the sidebar a little wider. Clear and undo twice,
   without a click on a file in between. Expect that file at the top and current after each Undo.
3. Search or pick a kind and clear. Expect only the files that match to go. With more files than fit
   in the panel, scroll the tree and click the icon on the heading that stays at the top.
4. Open Done. Point at a file and expect “Put back in Files”. Click it and expect the file in its
   folder. Point at the icon on the Done heading and expect how many files it puts back. Click it
   and expect only the viewed ones left. Clear again. Expect a check on viewed files and a
   crossed-out eye on the others, in line at the right edge with the letters before them. Click one
   that is not read and expect it open and alone in the diff. Press Q and expect it in the queue.
   Press M on another and expect its check, and the file that you came from. Press Space in one with
   several changes. Expect it in Files and the review at its next change.
5. Reload, and open another worktree on the same branch. Expect the same files in Done.
6. Edit a file that is not read and reload. Expect it in Files, with “Changed since cleared” in its
   header and arrows on its row.
7. Clear every file. Expect the diff to say that nothing is left to view, and Undo to bring back the
   file that was on screen.
8. Tab from the tree to the icon on the Files heading. Expect a whole focus ring and the same
   tooltip. Press Enter, undo, and do it again with Space. Expect no file marked as viewed. Press
   Down in the search field, with the tree at the top. Expect the current file to get the focus, not
   the icon.
9. Close the sidebar and clear with Ctrl+K. Expect the number of files and Undo below the diff.
   Press Undo and expect that line gone. Open the sidebar, make it as narrow as it goes and expect
   Done to keep its name, with the counts cut off and in full in the tooltip.

## Comment on a file and on the whole review

Use the fixture in a browser. Start with the comments list closed.

1. Collapse long.txt. Press Shift+C and write a comment. Expect it under the header and the file
   still closed. Press Escape. Repeat with Comment on file in the right-click menu.
2. Press B, C and C. Write about the review and press Escape. Expect the comment first in the list
   and the diff still at the same file. Copy all comments and check that the review comes first,
   then the file comments, without a code quote for any of them.
3. With a row focused, use Ctrl+K to pick Comment on whole review. Type and click another review
   comment. Expect the first text saved and the cursor in the comment you clicked.
4. Empty that comment, press Escape and immediately C. Press Escape and Ctrl+Z. Expect the original
   text back once, with no empty row.
5. Attach a file and close the list during the copy. Reopen it and expect the attachment on the
   right comment. Repeat but delete the comment while copying, undo and edit it before the copy
   finishes. Expect the edit to survive and Escape to leave the editor.

## Comment on lines

Go on with the same repository, in Unified, then do the first three steps in Side by side too. Use a
file with two changes and hidden lines between them.

1. Click a line number and press C. Expect a box under that line with the cursor in it, the line lit
   up and a line that joins the two. Type a few words with the letters j, v and c, and expect no
   other command to run. Press Escape and expect the text to stay, and C to work again. Do the same
   with the button beside the check, with Comment in the right-click menu and with Ctrl+K. Expect
   the two buttons in one solid box at the middle of the first selected line, and at the top of the
   screen, not cut off, when that line is above it.
2. Click one line number, Ctrl+click another past the hidden lines and press C. Expect one box under
   the last line that names both, a dotted line past what is between them and past the hidden lines.
   Point at another comment and expect its lines lit up and the other joining lines faint. Expect a
   speech bubble on the file in the tree, also while the pointer is on it, and “Has comments” in its
   tooltip. Delete the comments of a file and expect its speech bubble to go.
3. Select a few words and press C. Expect them underlined, also after a reload. Select from one line
   into the next and expect exactly that text underlined. Select all the text of two lines, without
   the space before it, and expect both lines lit up and nothing underlined. Triple-click a line far
   from the current change, press C and expect a box under that line.
4. Write a comment in a long file, scroll several screens away without leaving it and type. Expect
   the letters in the comment and no command to run. Make the window wide enough for the other
   layout, and expect the same.
5. Start a comment, write nothing and click a button below it. Expect the box gone and the button to
   have worked. Comment on a line between hidden ones after showing the whole file, then hide them
   again. Expect the comment at the nearest line, with the number of its own and a dotted bend.
   Write three comments on one line, click the bin of the second and press Ctrl+Z. Expect them in
   the same order as before, also after a reload.
6. Click the bin of two comments. Expect “2 comments deleted.” Press Ctrl+Z twice and expect both
   back. Do it once more with U. Delete one, then run Delete all comments with Ctrl+K. Press Ctrl+Z
   and expect all of those back in their places. Press it again and expect the first one. Empty a
   comment, press Escape and Undo, and expect its text back. Press Ctrl+Z in a comment and expect
   only its text to change, and U to write a u. Press Escape, then Ctrl+Z a few times in the diff,
   in Filter files and in Ctrl+K. Expect every comment to stay as it is.
7. Reload, and expect every comment in place. Beside the file of the saved comments, make a folder
   with the same name plus `.lock` and an empty file in it, so that a save waits for up to five
   seconds. At once type a few words in a comment at a normal pace, wait a moment and close the
   window. Open it again ten seconds later and expect every letter. Change a commented line in the
   working tree, add lines above another and reload. Expect the first to say that the line changed
   and show the old code, and the second to have followed its line without a word.
8. Make the saved comments read-only and type. Expect a message that says what to do and the text to
   stay. Make them writable again, type once more and expect the message gone.
9. Open a rendered Markdown file. Select a word and press C. Expect a box under the paragraph, the
   word underlined, and the same word underlined after Show source. Do it with a bold word and a
   removed one. Select from one paragraph into another, past hidden rows, and expect one box under
   the last one with a line that is dotted between them. Comment on a removed paragraph, a list item
   and a row of a table too, then reload and expect all.

10. Write a comment with two lines and end it with Shift+Enter. Choose Enter under Settings, Diff,
    and do the same with the keys the other way around, also in a comment that was open before.
    Expect the text without an extra line at its end, and the focus in the diff. With an input
    method, expect Enter to pick its word and not to end the comment.
11. Write a comment with bold text, code between backticks, a link, a list, a task, a quote and a
    fenced block. Expect each drawn as you type, Enter to go on with the list, and markers only at
    the cursor. Leave it and expect no markers, and the code below in the same place. Click the task
    and expect it done, also after a reload. Write `rows[0]` without backticks and expect its
    brackets. Tick a task in the middle of an edit, type on, and expect the letters in the comment.
    Click a bold word while the mouse moves a little, and expect a cursor and nothing selected.
    Press Enter many times at the bottom of the window, and expect the cursor to stay in sight.
    Paste 80 lines near the end of a file with another one below it, then in the last file. Expect
    the end of the text in sight both times.
12. Paste a picture in a comment, drop two files between two words, and pick one with the paperclip
    from an empty comment. Expect the picture and the names where you put them, in order, also after
    a reload. Click the picture, expect it large, and press Escape. Press Backspace after a file,
    expect all of it gone, and Ctrl+Z to bring it back. Attach a file of more than 50 MB and expect
    a message in the comment. Paste a file of 50 MB in an empty comment and press Escape at once,
    and expect the comment to stay and get the file. Drop a file beside the comments and expect the
    review to stay. Paste a file of 50 MB, press Ctrl+R at once, and expect the file in the newer
    review. Open a file beside the diff, paste a file of 50 MB in a comment there and press Ctrl+B
    at once. Expect the file in the comment in the main diff, in the copied text, and beside the
    diff when you press Ctrl+B again. Do the same with an empty comment, and by opening another file
    there. Fill a line with pictures, press Escape, click beside the last one and type. Expect no
    picture to go away and the code below to stay in place.
13. Delete the copy of a picture from the `attachments` folder and reload. Expect its name, type
    after it, and expect the saved comment to still hold the link.

## Keep the choices

Start the browser and Electron with the same empty `XDG_DATA_HOME` and `XDG_CONFIG_HOME`, on two
different repositories.

1. In the browser, group by kind, drag the sidebar wider and turn off Show previews by default in
   Settings. Reload both windows. Expect all three in both.
2. Change the grouping in one window and the width in the other without reloading. Reload both and
   expect both changes in both.
3. Cut the end off `lagotto/choices.json` in that folder and reload. Expect the review with the
   defaults and a message that names the file. Pick a grouping. Expect the message gone and a whole
   file. Reload and expect the grouping.
4. Set `version` in the file to 1000 and reload. Expect the review, the defaults and a message to
   update Lagotto. Pick a grouping and expect the file unchanged. Close the message.
5. Expect Show previews by default in `lagotto/settings.json` in the config folder, and nothing of
   it in `lagotto/choices.json`. Repeat steps 3 and 4 with `settings.json` and the layout.
6. Move `settings.json` elsewhere, leave a link to it and change the layout. Expect the link still
   there and the change in the file.
7. Replace both files with `{ "version": 8, "markdown": "source", "wrap": false }` as `choices.json`
   and reload the app. Expect Show previews by default and Wrap long lines off, and both in
   `settings.json`.

## Change the settings

Use the same fixture. Commit `{ "hide": ["*.snap", "docs/"] }` as `lagotto.json` on its `main`, and
change files that match on the branch.

1. Open Settings with Ctrl+, or ⌘, on macOS, from the button beside View, with Ctrl+K and from
   Filter files. Close it with Escape, with the hotkey and with a click outside. Expect the focus
   back where it was.
2. Change each setting with the keyboard alone. Expect the diff behind to follow at once, and the
   View menu to say the same. Press the arrow beside a changed setting. Expect the default, no arrow
   and the focus on the setting. Reload and expect what you chose. Turn Letter keys off. Press J,
   Shift+J, M, G G, / and ? and expect nothing, in the diff, the tree and the area beside. Expect
   Ctrl+D, Space, the arrows and Backspace to work, letters in a text field, and no tooltip or menu
   to show a letter. Run Next file from Ctrl+K. Reload and expect the letters still off.
3. On Projects, expect what to hide in all projects above a list of every project by name. Hide a
   file in all projects. Go to the page of the open project with the keyboard, and expect the focus
   on the way back. Hide another file there. Expect the bottom of the sidebar to count all of them,
   and its tooltip to say how many are hidden by lagotto.json and in all projects. Expect Filter
   files to say so too, and its button to open the page of this project. Close the sidebar and
   expect a row below the diff to say it.
4. On that page, expect the folder and a row for what all projects hide. Type a pattern that brings
   a file back, such as `!one.snap` or one file from the hidden `docs/`. Expect that file. Go back
   and expect the focus on the row of the project.
5. Press the button that shows the hidden files. Expect every file, and Settings to say that they
   show until you reload. Reload and expect the files that lagotto.json and all projects hide to be
   gone again.
6. Change `lagotto.json` on the branch, also without a commit. Reload and expect no difference.
7. Commit a `lagotto.json` on `main` with an unknown name, then one that is no JSON, and then a link
   to another file. Expect each review to open and to name what is wrong, also in Settings. Expect
   the message not to cover how many files are hidden.
8. Go to the page of another project, and hide a file there. Expect no row for lagotto.json and
   nothing changed in this review. Open that repository and expect the file hidden. Remove a
   repository from the disk, reload and expect it gone from the list. In the desktop app, pick “Open
   project…” below the list. Expect Settings to close and the dialog for a folder.
9. Commit the removal of `lagotto.json` on `main` and reload. Expect no row Shared with the team.
10. In a window of 1200 by 800, switch between the pages with every setting changed, a missing font,
    a wrong editor command and a `settings.json` that cannot be saved. Expect only Diff to scroll
    and the dialog to keep its size and place. Make the window 400 pixels high and expect to scroll
    to the end of each page, with the footer in sight.
11. Repeat in a window under 640 pixels, in light and dark. Expect the pages in a row at the top and
    each control below its text.
12. On the page of another project, type a name. Expect it at the top of the page, in the list in
    its new place, and in Ctrl+O and its search. Open that project and expect the name above the
    files. Reload and expect it still. Press the arrow beside the name and expect that of the
    folder.
13. On the page of the open project, type the name of another branch under Compare with, and pick
    one that it suggests. Expect the diff behind to stay until you close Settings, and then only the
    changes since that branch, with its name as the base. Expect `lagotto.json` from it. Reload and
    expect the same. Type a name that no branch has, close Settings and expect the usual branch and
    a message that says so, also in Settings. Empty the field and expect the usual branch.
14. Hide a file in another project and add a comment there. Go back, and on the page of that project
    press Remove. Expect the list without it, and a message with Undo that goes away after some
    seconds. Expect Ctrl+O not to list it either. Remove one more and press Undo with the keyboard
    alone. Expect it back in its place. Open the first project again and expect the comment, and the
    file still hidden.
15. Press Ctrl+O, right-click the project on screen and pick Remove from Lagotto. Expect the last
    review of another project, with the message. Press Undo and expect the first review. Remove
    every project. Expect the start page without them, and Undo to open the last one again. Remove
    it once more, restart without `--repo` and expect the start page, not that review.

## Change how code looks

Open a review with long lines, tabs and a Markdown file with code. Open Settings on Appearance.

1. Scroll to the middle of a long file. Change the text size to 10 and to 24, the tab width, the
   font and the syntax theme. Expect the same line at the top each time, in both layouts, with long
   lines wrapped and not. Expect the preview and code in rendered Markdown to follow, and other text
   to stay. Hide or show whitespace changes right after one of these changes, and expect the same.
2. Look at Å at 10 and at 24 pixels. Expect nothing cut off.
3. Type a font that is missing, one with letters of different widths and one with a quote in its
   name. Expect Settings to say when it is missing, and the diff to stay readable, also in deeply
   indented lines in a narrow window. Reload with a missing font and expect the review in IBM Plex
   Mono.
4. Go to the font field. Expect the fonts of the computer as suggestions, once the browser may read
   them.
5. Copy lines with tabs at two tab widths. Expect the text of the file, with its tabs.
6. In each syntax theme, in light and dark, press J, mark a change as viewed and search for a word.
   Expect the current change, the viewed lines and the matches to stand out.

## Use the right-click menus

Repeat in the browser and in Electron, in light and dark. Use a disposable clipboard.

1. Right-click a file in the tree that is not selected. Expect its row marked, and neither the
   selection nor the diff to move. Expect the names of the groups in line with their first action,
   and the hotkeys at the right edge. Copy the path, then the file name, and check the clipboard.
   Expect the path to start with the folder of the repository, so that another program can open it.
2. Scroll into a file, then collapse a file above it from the tree. Expect the line at the top to
   stay put. Open the menu again and expect Expand file. Repeat from a file header.
3. Select code and right-click it. Expect the selection to stay and Copy to copy it. Repeat with
   rendered Markdown. On macOS, use Ctrl with a click too. Click to clear the selection, right-click
   a keyword or a comment and expect no menu of ours. With code selected, collapse its file from the
   menu and expect the selection to go. Select code again, collapse another file from the tree and
   expect the selection to stay. Right-click a keyword on a line outside it and expect no menu of
   ours.
4. Right-click the branch name and copy it. Copy it with Ctrl+K too. Expect Tab to skip the name.
   With a menu open, right-click a file and expect its menu instead. Open the menu of a selection,
   press Ctrl+C and expect the menu gone and the text copied. Double-click a word of the branch name
   and drag over code. Open the View menu, press Escape and Ctrl+C, and expect the code. Comment on
   a line, drag over other code and double-click a word of the comment. Press Escape and Ctrl+C, and
   expect the word.
5. With the keyboard alone, open the menu of a file in the tree and of a selection with Shift+F10.
   Expect it beside what it is for, with its first action marked. Go through every group with the
   arrow keys. In the menu of the file, type `path` and expect Path marked. Wait a second between
   letters from here. Type O, E and M, and expect the row that shows the letter marked and nothing
   run. Type C twice and expect Path and then File name. Collapse the file, open its menu again,
   type E and expect In editor marked, not Expand file. Press Escape and expect the focus back where
   it was. Select the start of a long line, scroll it out of view sideways and expect the menu
   inside the diff.
6. Make the clipboard refuse, for example by replacing `navigator.clipboard.write` and `writeText`
   in the console. Copy selected code, rendered Markdown and the branch name. Expect “Could not
   copy” each time, gone after four seconds. Let the clipboard work, copy again right after a
   failure and expect the message to go at once.
7. Hide a file, files like it and a folder from their menus, also a folder that shares its row, and
   a file from its header and from the matches of a text search. Expect each in the Hide field.
8. Right-click the Queue, Files and Done headings, also on their button and with Shift+F10. Expect
   Move all back to Files, Clear the rest and Put back files not read, and expect each to do what it
   says. Expect no heading without files. Expect Clear the rest grey while every file in Files is
   viewed in part, and Put back files not read grey while Done has only viewed files. Group files by
   kind, right-click Code and expect only the actions for folders.
9. Go to a change with J and press Y. Expect a message with its path and line numbers until the next
   key, and in the clipboard the same place and its code, with an empty line below. Repeat with a
   few selected lines, a removed line, a deleted file, an unchanged file beside the diff, a row of
   the text search, a row of a definition and a comment in the list. Expect the diff to stay where
   it is. Press Y on a picture and expect “Nothing to copy here.” Press Shift+Y and expect every
   comment, and without comments “No comments to copy.” Press Ctrl+P, paste a place that Y copied
   and expect its lines beside the name. Press Enter and expect them on screen and selected, also
   between hidden lines, past the end of the file, in a deleted file and in one that did not change.
   Press Backspace and expect the place from before.
10. In Electron, misspell a word in a comment, wait for its red line and right-click it. Expect the
    system’s menu with suggestions, Cut, Copy and Paste. Pick a suggestion and expect it in the
    comment, and Ctrl+Z to undo it. Right-click the field of Filter files with nothing selected, and
    expect Cut and Copy grey and Paste to work. Right-click a file header, and expect only our menu.
11. Add a second repository and press Ctrl+O. Right-click its name above its branches. Expect
    Project settings…, Copy folder path and Remove from Lagotto, and copy the path. Expect the whole
    path, without ~. Expect the list to stay open. Open the menu again and press Escape twice.
    Expect first the menu and then the list to close. Repeat after typing a part of its name, and on
    a project behind “more projects”. Pick Project settings… and expect the list gone and Settings
    on the page of that project, not the one on screen. Right-click a branch in the list and expect
    no menu. Press Ctrl+K, type `project settings`, press Enter and expect the page of the project
    on screen.
12. In Electron, type `one src/two.ts three` in the field of Filter files, in Ctrl+F, in Ctrl+K and
    in a comment. Put the cursor before `three` and press Ctrl+W. Expect the path and the space
    after it gone, and what the field finds to follow. Press Ctrl+Z and expect them back, then
    Ctrl+Shift+Z and expect them gone. Press Ctrl+D, Ctrl+U and Ctrl+E, and expect the next letter
    gone, then all before the cursor, and then the cursor at the end. Type a comment and press
    Ctrl+U at once. Expect Ctrl+Z to bring it back. In Filter files, type a text wider than the
    field, press Ctrl+W until its start and expect the cursor always in view. With `XDG_DATA_HOME`
    in a folder with a space in its name, attach a picture, press Ctrl+W and expect the whole
    picture gone. Expect the window to stay open.

## Read the tooltips

Use a repository with more files than the tree can show. Repeat in the browser and in Electron, in
light and dark.

1. Rest the pointer on Filter files. Expect its name and what it shows after a short wait. Move to
   View and along the tree and expect the same wait each time. Move the pointer slowly along one row
   of the tree for a few seconds and expect no tooltip until it stops.
2. Rest on files in the tree. Expect the full path and the status of each file beside the row, with
   the rows below it in sight, and no stutter. Scroll and expect the tooltip to go. Rest on a closed
   folder and expect how many files it holds. Read the branch name, a file header, its old name, its
   line counts and a link in rendered Markdown the same way.
3. Rest on a file header and on “4 left” at its right end. Expect both tooltips inside the window.
   Rest on “Viewed” and expect none, because it would say the same. Rest on an old name in a header,
   first in full and then cut off by a narrow window. Expect a tooltip only when it is cut off.
4. With the keyboard alone, tab through the sidebar and move along the tree. Expect a tooltip for
   each control and file after the same wait, and none for those you pass. Expect it gone after
   Escape. Go back with Shift+Tab, letting go of Shift first, and expect the same tooltips. Click a
   file, move the pointer to the diff and press Page Down. Expect the list to scroll and no tooltip.
5. Press Filter files. Expect the tooltip to go and stay away while the menu is open.

## Follow the system theme

Use a repository whose changes include code with a changed word in a comment and in a string, and a
Markdown file. In Electron, change the system theme. In a browser, emulate `prefers-color-scheme`.

1. Scroll into a diff, select a few lines and switch the theme. Expect the whole window to change at
   once: the sidebar, file headers, code, changed words and scrollbars. The scroll position and the
   selection should stay, and no element in the diff should be replaced.
2. Read the computed text and background colors on a changed word in both themes. Expect the
   `--color-syntax-*` and `--color-code-*-word` values from `theme.css` for that theme, and at least
   4.5:1 between them.
3. Expect a faint fill behind the code of each changed line, but not behind its number, and a
   slightly stronger one on the words that changed. Expect no fill behind the code of a new or a
   removed file. Do it in one column and side by side. Mark the lines as viewed and expect both
   fills gone. Scroll far away and back, and expect the marks on the same words.
4. Repeat the switch on rendered Markdown and on the command menu. Save a screenshot of each theme.
5. Check that text renders in IBM Plex Sans and code in IBM Plex Mono with the network offline.
6. In Electron, resize the window after the switch. The edge should not flash the old background.
   The window buttons should match the file header and not cover its controls. Drag the window by
   the top of the sidebar, then check that the filter button below it still responds to a click.
7. In Electron, start Lagotto in each theme. Expect an empty window in the color of the page, with
   its buttons, before the review shows, and no flash of another color. Start it again and close the
   window while it is empty. Expect the runner to end without an error.

## Show hidden code

In a fresh disposable repository, commit a file of 300 lines with several functions, some of them
longer than the window is wide, and a file of a million lines. On a feature branch, rename a file
and change one line of it. Change the first file at its first line, in the middle and near the end,
so one gap is shorter than 20 lines. Let another file end without a newline.

1. Change a line deep inside a nested TypeScript function with a comment above it. Check the name,
   direction and line count on each side. After the count, expect the first sentence of the comment,
   cut off where the row ends, and the whole comment under the pointer. Expect only the name in the
   next row of the function, with the comment under the pointer. Expect no sentence for a comment
   that only holds a line for a tool, for a class, or for a function that the branch did not change.
   Click above the change to show the start and its comment. Press Enter to reach the outer
   function. The row should stay in place. Below the change, open to the end. Between functions,
   expect the start below before the end above. Right-click to show all remaining lines in just that
   gap. Where neither edge is hidden, expect the usual line count. The gap at the end of a file
   appears shortly after the file does.
2. Edit the working files without reloading. Open each gap from both sides and in full, in both
   layouts and in a narrow window. Compare text and both line numbers with the committed files. The
   code beside the arrow should not move, also when the lines above it wrap.
3. Drag from one change across opened lines into the next, copy and compare. Press Space. Only
   changed lines should count as viewed. Press J and K. They should skip the opened lines.
4. Open gaps with the keyboard alone. The focus should stay on the gap while there is one.
5. Show a whole file from its middle with Ctrl+K and from its right-click menu, and hide the
   unchanged code again. Do it for a closed file from its menu and expect it to open, with its
   header where it was. Do the same with Show source. The line at the top should stay where it can.
   Collapse and expand a file with open gaps. They should still be open.
6. Show the whole file of a million lines. Jump to its start, middle and end. The number of mounted
   rows should stay in the hundreds.

## Hide whitespace changes

In a fresh disposable repository, commit a TypeScript file of 2,000 lines, a short TypeScript file,
a Python file and a YAML file. On a feature branch, put a third of the long file inside an `if` and
change a few lines in and outside it. Change only the indentation of the other three. Start with an
empty `XDG_DATA_HOME`.

1. Expect the `if` and the edited lines as the only changes in the long file, and counts that match.
   The short file should say Only whitespace changed. Both headers should have a crossed-out space
   bar, whose tooltip says Show whitespace changes in this file. The Python and YAML files should
   show their changes and have no such icon.
2. Scroll halfway into the moved block and click the crossed-out space bar, then the plain one that
   takes its place. Its tooltip should say Hide whitespace changes in this file. The line at the top
   should stay both times, and so should the icon, also with some changes viewed. Scroll to a moved
   line far from an edit and hide whitespace again. The nearest line below it should come to the
   top. Repeat in both layouts, and with a gap at the top.
3. Turn off Hide whitespace changes in the View menu, turn it on in Ctrl+K and expect the same.
   Repeat in Settings, and put it back with the arrow. The choice should clear a selection and the
   choices for single files. Reload and expect it kept.
4. Open a gap in the moved block, edit the working file without reloading and copy across the gap.
   Expect the text of the new version as it was when the review opened.
5. Press J and K. They should pass the file where only whitespace changed. Shift+J should stop
   there.
6. Mark every change of the long file with Space. The file should count as viewed, also after the
   crossed-out space bar is clicked and after a reload.

## Load newer changes

Use a fresh fixture. Press R for each load, and once with the focus in the area beside the diff.
While the cursor is in a text field, or a menu or Settings is open, press Ctrl+R instead, or ⌘R on
macOS. Expect R alone to be a letter in a field.

1. Scroll to the middle of long.txt. Add three lines at its top, then load. Expect the same line in
   the same place, without a flash, and the added lines above it. Load again ten times without an
   edit and expect nothing to move. Press J and load. Expect the same change marked, and the next J
   to go on to the next change.
2. Open hidden lines, close a file, select two files and search for a word. Go to its second match.
   Edit another file and load. Expect the same lines open, the same files closed and selected, and
   the search at the same match, with its matches still highlighted.
3. Mark a file as viewed and load at once. Expect the mark. Edit that file and load. Expect it open,
   with “Changed since viewed” in its header.
4. Undo every change of the file you are at and load. Expect the next file, and a message that the
   other one is no longer in the diff, which goes away by itself. Select only the file you are at
   and do the same, once with a file that is viewed. Expect the next file, with every file in the
   diff again.
5. Rename `.git` and load. Expect a message, and the review as it was, which still scrolls to pages
   you have not seen. Rename it back and load. Expect the message to go away.
6. Scroll to the end of long.txt, so that the next file fills most of the screen. Undo the last
   change of long.txt and load. Expect the lines of the next file in the same place. Go to the first
   file. Delete it, add a file that sorts before it, and load. Expect the header of the deleted file
   above its red lines.
7. Open the menu of a file in the tree, add a file above it and load. Expect the menu to close, no
   row left marked for it, and the focus back where it was.
8. Put three files in the queue, put one off, and clear the rest. Add a file that sorts before them
   and load. Expect the same files in the queue, in the same order, and the new one in Files. Edit a
   cleared file and load. Expect it back in Files.
9. Write a comment. With the cursor in it, add a line at the top of its file, load and type on.
   Expect the box in the same place, under the same line, with every letter in it. Load with the
   cursor in a comment without text, and expect the load to wait for the first letter. Type on, and
   expect every letter in the box. Scroll far away from a comment you are writing, load and type,
   and expect every letter in it. Do the same in a rendered document. Do it once more with Settings
   open during the load. Take the changes out of the file while you write, load and type on. Expect
   no command to run and a message that the comments come back with the file. Edit another file and
   load. Press C right before the newer diff shows and type on. Expect the box on the lines you were
   at, and no command to run. The first letters can be missing. Do the same with the Comment button
   of selected lines. Click another file right after C, and expect that file and no box. Press C the
   same way with an edit in the file you are at. Expect no command to run, also when no box opens.
10. Check out another branch and load. Expect its name, its first file and its own marks.
11. Load from the command menu, and with Settings open. The page should never reload. Press F5 in
    the browser and expect the page to reload.
12. Write a comment, open the same review in a second window and add a word to the comment there.
    Load in the first window and expect the word there. Type on in the first window, reload both and
    expect everything that was typed in either. Now add a different word in each window without
    loading. Expect a message that both texts are kept. Keep typing in the second window and undo
    the last word. Expect the cursor to stay in the comment and both texts to be there after a
    reload. Edit one comment in the first window and delete it in the second. Expect a message and
    the newer text to stay after a reload. Expect no Undo for that delete. Edit the kept text and
    reload to see the edit. Repeat on a review comment, loading with the cursor in the second text
    before typing on. Expect the edit in that text alone. Leave a review comment open and change it
    in the other window. Load with Ctrl+R in the open box. Expect its own text and cursor to stay.
    Type one more letter and reload. Expect both texts. Repeat, but close the box without typing.
    Expect the list and the reopened box to show the other window's edit. If that window deleted the
    comment, expect it gone from the list.

## See that the review is out of date

Use a fresh fixture. Allow about three seconds for each change to show.

1. Expect no button beside the branch. Edit the file you are at. Expect an orange button with 1, and
   “Out of date” in the header of the file. The code should not move. Point at both and expect a
   tooltip.
2. Add a file and delete another. Expect 3. Put all three back as they were and expect the button to
   go away.
3. Edit four files, one of them in a closed folder. Expect no marks in the tree. Point at the button
   and expect an orange ring on each file and on the folder. Move away and expect them to go. Reach
   the button with Tab and expect the rings again. Point at a file with one and expect “Out of date”
   in its tooltip. Add a file while you point at the button. Expect its tooltip to say that the file
   is not listed yet.
4. Run a loop that saves files twice a second. Expect only the number to change. Close the sidebar
   and expect the button beside the one that opens it.
5. Focus the button and press Enter. Expect the changes, no button, and the focus in the diff.
6. Hide the window, edit a file and show the window. Expect the button at once.
7. Check out another branch. Expect “now on” and its name under the branch, a button without a
   number, no “Out of date” in the headers, and no rings. Load and expect that branch.
8. Start a rebase that stops at a conflict. Expect nothing new to show until it ends.

## See what came with a load

1. Mark one file as viewed. Edit it, the file you are at and two others, add a file, and load.
   Expect a orange dot in the tree and “Updated” in the header of each, except the viewed one, which
   says “Changed since viewed”.
2. Go to another file with a dot. Expect the dot of the file you left to go away. Edit a file
   without a dot and load. Expect a dot there too, and the others still there.
3. Go through the files with a dot. Expect each dot to go away once you move on.
4. Load changes in the last files of the diff, all short. Scroll to the end and back up. Expect
   their dots to go away. Load again and mark a file with a dot as viewed. Expect only its dot to go
   away.
5. Close a folder with such files. Expect a dot on it.

## See only what changed since an earlier load

Use a fresh fixture with an empty `XDG_DATA_HOME`.

1. Expect “against main” under the branch, one row “Whole branch” with its files, + and −, and
   nothing to happen on W. Edit two files and load. Expect a second row, “Since your load at” with
   the time of the first load, in orange. Narrow the sidebar and expect the number of files to give
   way first, then the words.
2. Press W, or click the row. Expect only those two files, the old lines in red and the new ones in
   green, and you to be in the file that was open, or else in the next one with edits. The row is
   filled and no longer orange. Click it again and expect nothing to happen. Point at each row and
   expect the branch that the review is compared with, or the number of edits and the time of the
   load.
3. Scroll, press W twice, and expect the line you read to stay in place both times. The files that
   you closed or selected before are closed or selected again. Do the same in the middle of a new
   file, and expect the same edit to be the current one again.
4. Press Space on an edit, then W. Expect the same lines marked as viewed in the whole branch.
5. Comment on two lines and copy the comments. Edit one of the lines and a third place, load, make
   another edit and load again. Expect “Since you copied comments”. Press W and J. Expect a stop at
   each edit, and at the comment on the line that nobody edited. Comment on a line and copy, then
   delete the line and load. Expect the comment at the red line. Comment on a line of a file that
   the branch deleted, copy, edit another file and load. Expect the deleted file among the new
   edits, named as deleted, with its code around the comment not in red. Expect a stop there, and
   the same line number in the copied text as in the whole branch. Comment on another line there and
   expect it copied as an old line too.
6. Copy the same comments again, edit and load. Point at the row and expect the same time as before.
7. Commit the edits, then rebase onto a newer main and load. Expect no edits from main. Rebase onto
   a main that edits one of your lines, and keep only yours. Expect the line of main in red and
   yours in green.
8. Hide the sidebar. Expect the number of edits beside the button that opens it while they are new,
   and the words of the row while they are shown. Expect neither over the name of the file.
9. Go to the second file with edits and press R without editing anything. Expect the same edits,
   file and place, and no glimpse of the whole branch. Edit a third file and press R. Expect its
   edits, still under “Since”. Edit lines around the current change of a long file, load and expect
   the closest edit to be the current one. Press W and expect the whole branch with that edit.
   Change a picture and load. Expect the comparison to say that a binary file changed.
10. Make the folder `lagotto/loads` in `XDG_DATA_HOME` read-only, edit and load. Expect a message
    that the next load cannot say what is new, and a review that works. Make it writable again.
11. Load an edit, press W, then pick another branch to compare with. Expect the whole branch and no
    edits there the first time. Go back to the first branch and expect the same edits and time as
    before.
12. Check out another branch while the edits are shown. Expect “now on” and its name above the rows,
    and those to still go back to the whole branch.
13. Render a long Markdown file, comment on a paragraph and load. Edit another paragraph far from it
    and one in a second Markdown file, load and press W. Expect both files rendered, with only the
    new edits marked. Press J and expect a stop at the edit and at the paragraph with the comment,
    which shows the comment under it. Press J to an edit, then W twice, and expect it to be the
    current one both times, also in a short document that comes last, below long code. Press Space
    there, then W, and expect it to be viewed in the whole branch. Press W and Show source in the
    menu of the header, and expect the same edits. Comment on a Markdown file, edit only another
    file and load. Expect the first one as source.
14. Edit a test and a source file, and load. Hide the tests with the filter and press W. Expect no
    test in the list, and the bottom row to count it as hidden. Expect the orange dots to stay.
    Change the filter, press W and expect the same filter. Pick a kind of file that has no new edits
    and press W. Expect “Every file is hidden.”, and the filter to let that kind go.
15. Go to a file without new edits and press W twice. Expect another file, and then the first one
    again, at the line where you left it. Do it once more, but go to a third file in between. Expect
    to stay in that file. Load another edit, go to the last file with edits and press W. Expect to
    stay there.
16. Edit a line, change only the spaces of another, and load. In both views, add up the numbers in
    the headers of the files and expect the sum in the row. Do it again with a filter, with
    whitespace changes shown everywhere, and with those of one file shown. Expect the row of the
    other view to change with it, and to say the same once you open that.
17. Load a branch that changes one file. Edit that file, edit one that the branch did not change,
    and load. Press W. Expect the header of the first to say “Whole branch” with its lines there,
    and that of the other “Same as in the whole branch”. Undo a change of the branch, load and press
    W. Expect “Not in the whole branch”. Press W again and expect none of these words. Narrow the
    window and expect the words to give way before the path. Rename a file with `mv` only, load and
    press W. Expect no “Same as in the whole branch” in its header, because the whole branch lists
    it as a new file. Comment on a file, copy, edit another one, load and press W. Expect “No new
    edits” in the header of the first.

## Review Markdown

In a fresh disposable repository, commit a README.md on main with a heading, a paragraph, a list
with a link, 250 numbered paragraphs separated by blank lines, a fenced code sample and an HTML
comment. Include a remote image with a disposable URL. On a feature branch change one word near each
end, the link destination and the comment. Run both hosts as above.

1. With an empty `XDG_DATA_HOME`, check that the rendered view shows the old word struck through and
   the new word underlined. Verify that the header says “Some changes hidden”, and that the
   background of an edited block is as that of the others. Check the network log for zero image
   requests. On a fresh load, wait for the preview, tab from the file title to those words and press
   Enter. Check that the source opens with the exact edits and the title has the focus. Pick Show
   preview in the right-click menu of the header and scroll into the next file before loading
   finishes. The dock should stay on that file. With an earlier file docked, open hidden lines in a
   Markdown file below it. The dock and scroll position should stay put.
2. Return to the rendered view. Modify the working file without reloading. Open lines from each end,
   then the rest of the gap. Expect the original snapshot. Check that the header stays put and only
   nearby paragraphs are mounted. Drag between partial words across the gap and copy in a disposable
   clipboard. Check the text in both directions, excluding controls. Scroll down and hide unchanged
   code from the menu of the header. If the file now fits and another file follows it, its first row
   should sit directly below the dock. Repeat by switching from a lower source hunk to the rendered
   view. Check that the top remains reachable when a loading page measures shorter than estimated.
3. Press Ctrl+K, or ⌘K on macOS, search for `rendered` and run Show previews by default. Check that
   the selected file and scroll position stay the same. Reload to check the default. Switch just
   this file to the rendered view and reload again. Expect the source. Then scroll to a lower change
   of a long Markdown file with no file below it and pick Show preview. Expect the same change at
   the top. Repeat with a last file whose preview is shorter than the window but whose source is
   not. Expect M to mark that file, although the one above is at the top.
4. End a branch with three long Markdown files and a short file of code. Click in the code of the
   first file, press End once and expect the last line of the review at the bottom edge. Scroll up
   at once after End on a fresh load, and expect the diff to stay where you scrolled to.
5. Add an oversized Markdown document to the large branch journey. Check for an explicit source
   fallback, distant jumps and bounded mounted rows. Follow [cleanup](../README.md#cleanup).

## Review pictures

In a disposable repository, commit a PNG and an SVG on main. On a feature branch, change part of the
PNG, save another PNG again with the same pixels, add one, delete one and rename a text file to end
in .png. Also make one PNG half as wide, shrink one from over 8 MB and one from 9,000 × 9,000
pixels, and empty an SVG. Run both hosts as above.

1. Check that both versions sit side by side with their sizes, and that orange marks only the pixels
   that changed. Narrow the window until a size is cut off. Rest the pointer on each caption and
   expect the full width and height. Expect a sentence instead of a third picture for the one with
   the same pixels.
2. Expect the SVG drawn at first, with Show source in its menu. Turn off Show previews by default,
   reload and expect its source, and the PNGs still drawn. Turn it on again.
3. Expect one version for the added and the deleted picture, and Preview unavailable with Git's own
   message for the text file.
4. Expect the orange marks to line up with the faint picture for the PNG that changed size. For the
   two that shrank and the emptied SVG, expect the version that can be drawn, and “Cannot draw this
   picture.” for the other. In a narrow window, no caption should cover the next picture.
5. Overwrite the PNG without reloading, scroll far away and return. Expect the original versions.
6. Click the old, the new and the marked picture of a file. Expect each as large as the window, and
   a very long one as wide as it is, with the rest below. Close them with Escape, Enter and a click.
   Press M while one is open and expect no file marked. Close it, press Space and expect the change
   marked and no picture open. Open one with Tab and Enter too.
