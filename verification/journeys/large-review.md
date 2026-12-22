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

1. Time navigation to the first readable line. Inspect review RPC frames. The first viewport should
   load without receiving the rest of the patch. Record the initial payload size.
2. Scroll the sidebar to the end and time a jump to change-09999.txt. Check the first and last
   lines, then return to the start. In the single file, jump directly to line 1,000,000. In the
   mixed case, jump to change-05000.txt, collapse it and reopen it. The sidebar must follow.
3. Scroll repeatedly through all four quarters. At 1280 × 720, aim for a first line within three
   seconds, jumps under 500 ms and fewer than 1,000 mounted code lines. Count `[data-line]` nodes
   inside each mounted `diffs-container` shadow root. Record frame intervals, transferred bytes,
   sampled peak JS heap and heap after garbage collection before and after repeated passes. Compare
   two runs on the same machine. Check that retained memory levels off. At 130% scale, scroll
   quickly in both directions within a long file. Its header must stay flush with the top of the
   review pane. Check that the next header pushes it out at the file boundary. Jump to the file
   immediately after a long file and scroll up 100 pixels in one step. Before the next scroll event,
   the previous header should already cover the top of the pane. Fling across several files and
   reverse direction before the next page loads. The bar should stay opaque, skip intermediate names
   and fade to the correct file on settling. Reverse again during the fade. Check captured frames
   for blank headers or a flash of the old filename. During a fast downward scroll, land half a
   header height before a file boundary and immediately cross it. The filename should stay
   vertically centered throughout the handoff. Stop halfway through that boundary from both
   directions. Repeat with a slow final step. Check that the lower half of the header targets the
   same file during and after the fade. Wait 300 ms and click the bottom half of the title. The
   header should stay still and collapse the displayed file. Collapse the next file or let Markdown
   finish loading above or below the viewport. The current header should stay in place. If a shorter
   measured page moves the next file to the top, check that its header and click target match the
   sidebar without another scroll. Approach the same boundary slowly and check for immediate native
   push-away. Repeat over a rendered Markdown code block and check that no code paints over the
   header. Keep the pointer still over the header during a fling and click as it settles. Check that
   the button under the pointer toggles on the first click. With reduced motion enabled or on
   sidebar jumps, expect an immediate switch. Check collapse on the final file. In a new Markdown
   changeset, check the left border and background between the metadata table and paragraph at 125%,
   130% and 150% display scale. Neither should have a seam.
4. Drag from mid-line through several screens while scrolling, then copy with Ctrl+C or Cmd+C.
   Compare against the exact substring of the generated lines joined by newlines. Repeat backwards,
   across a file boundary and after scrolling back to the anchor. Exclude gutters and file headers.
   For both sides, replace the text in a disposable tracked file, commit it as the base, then edit
   those lines again on a feature branch. Include tabs and Unicode in the text.

Record the revision, machine, browser and results. Save screenshots and follow
[cleanup](../README.md#cleanup).
