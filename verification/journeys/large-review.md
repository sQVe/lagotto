# Review a large branch

Run each command separately and keep the three printed paths for cleanup.

```sh
LAGOTTO_FIXTURE=combined pnpm fixture
LAGOTTO_FIXTURE=single pnpm fixture
LAGOTTO_FIXTURE=mixed pnpm fixture
```

Check each repository independently with `git -C <path> diff --numstat main`. Expect one million
additions and zero deletions. The combined fixture has 10,000 files of 100 lines each. The single
fixture has one file. The mixed fixture has 9,999 short files and 900,010 lines in change-05000.txt.

Run `pnpm dev --repo <path>` and `pnpm dev:desktop --repo <path>`. Use T3 or a fresh headless
Chromium context and an isolated display for Electron. Use a disposable clipboard for copy checks.

1. Reload a small review a few times and record the frames. No file should move or change size after
   it first appears. Time navigation to the first readable line. Inspect review RPC frames. The
   first viewport should load without receiving the rest of the patch. Record the initial payload
   size.
2. Scroll the file tree to the end and time a jump to change-09999.txt. Repeat with a 703px-tall
   diff at 67%, 75%, 100%, 125%, 130% and 150% browser zoom, including a review larger than 30
   million CSS pixels. Confirm the last file in the tree stays selected after the jump. Check the
   first and last lines, then return to the start. Jump to the second file. Zoom to 80% and back.
   Expect the header, tree and Shift+C to agree with the first line of code. In the single file,
   jump directly to line 1,000,000. In the mixed case, jump to change-05000.txt, collapse it and
   reopen it. The sidebar must follow.
3. Scroll repeatedly through all four quarters. At 1280 × 720, aim for a first line within three
   seconds, jumps under 500 ms and fewer than 1,000 mounted code lines. Count `[data-line]` nodes
   inside each mounted `diffs-container` shadow root. Record frame intervals, transferred bytes,
   sampled peak JS heap and heap after garbage collection before and after repeated passes. Compare
   two runs on the same machine. Check that retained memory levels off. At 130% scale, scroll
   quickly in both directions within a long file. Its header must stay flush with the top of the
   review pane. Scroll slowly across a boundary, fling across multiple files, then reverse
   direction. Capture frames at 100%, 125%, 130% and 150% scale. The dock should stay at the same
   vertical position throughout, including while deferred pages load. Each inline header should
   scroll out of sight before its file takes over the dock. Check that the sidebar follows it. Stop
   halfway through a boundary from both directions. Repeat with a slow final step. Click the lower
   half of the dock and check that the displayed file collapses on the first click. Expand it again,
   then collapse the next file from its inline header. Repeat with reduced motion enabled. Jump to a
   last file taller than the window while Markdown above it is still loading. Its first line should
   sit below the dock. Repeat with a short last file, which should end at the bottom edge. Check the
   dock controls and keyboard focus after switching Markdown views. Check lines 96 and 97 in a
   continuous addition with classic scrollbars. There should be no scrollbar track between the two
   pages. Scroll a long line sideways using Shift+wheel. In a new Markdown changeset, check the left
   border and background between the metadata table and paragraph at 125%, 130% and 150% display
   scale. Neither should have a seam.
4. Drag from mid-line through several screens while scrolling, then copy with Ctrl+C or Cmd+C.
   Compare against the exact substring of the generated lines joined by newlines. Repeat backwards,
   across a file boundary and after scrolling back to the anchor. Exclude gutters and file headers.
   For both sides, replace the text in a disposable tracked file, commit it as the base, then edit
   those lines again on a feature branch. Include tabs and Unicode in the text.

5. Search the text of the combined fixture for `line 77`, then for something absent. Expect an
   answer within 500 ms, fewer than 1,000 mounted code lines, and the list of matches to scroll
   without gaps. Type quickly and expect the matches of the last thing typed. Press Shift+Enter on
   the first match, which goes to the last one far below. Expect the diff there at once.

Record the revision, machine, browser and results. Save screenshots and follow
[cleanup](../README.md#cleanup).

## Large rewrites

In a disposable repository, commit 2,000 files on main, one of them with 300,000 lines, and replace
nearly every line on a feature branch. Compare the time until the review opens with the base branch.
Scroll halfway into the long file and switch between Side by side and Unified. Expect the line at
the top to stay and the switch to take under 500 ms. Jump to the last file in both layouts.

Repeat with files that are only indented anew, apart from every fiftieth line. Opening should take
about as long as on the base branch. Hide and show whitespace changes halfway into the long file and
expect the same as for the layouts.

Repeat the jumps and the scrolling at a text size of 10 and of 24. Change the text size halfway into
the long file. Expect the line at the top to stay and the change to take under 500 ms.

## Rendering and cancellation

Open a fresh browser context on the dev URL. In the console run
`await import('/verification/widePages.ts')`. The check renders two wide pages, pans the first and
closes the viewport while a third page is pending. Expect both pages to display the test line and
pan together. The pending read should be aborted. The check then wraps long lines, scrolls to the
second row of one, and expects it to stay at the top through two widths, with wrapping off and on,
and through other text sizes, fonts and tab widths. Check the console for assertion failures.
