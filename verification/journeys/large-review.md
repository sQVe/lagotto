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
2. Scroll the sidebar to the end and time a jump to change-09999.txt. Repeat with a 703px-tall diff
   at 67%, 75%, 100%, 125%, 130% and 150% browser zoom, including a review larger than 30 million
   CSS pixels. Confirm the last sidebar entry stays selected after the jump. Check the first and
   last lines, then return to the start. In the single file, jump directly to line 1,000,000. In the
   mixed case, jump to change-05000.txt, collapse it and reopen it. The sidebar must follow.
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
   then collapse the next file from its inline header. Repeat with reduced motion enabled. Jump to
   the last file while Markdown above it is still loading. Its first line should sit below the dock.
   Check the dock controls and keyboard focus after switching Markdown views. Check lines 96 and 97
   in a continuous addition with classic scrollbars. There should be no scrollbar track between the
   two pages. Scroll a long line sideways using Shift+wheel. In a new Markdown changeset, check the
   left border and background between the metadata table and paragraph at 125%, 130% and 150%
   display scale. Neither should have a seam.
4. Drag from mid-line through several screens while scrolling, then copy with Ctrl+C or Cmd+C.
   Compare against the exact substring of the generated lines joined by newlines. Repeat backwards,
   across a file boundary and after scrolling back to the anchor. Exclude gutters and file headers.
   For both sides, replace the text in a disposable tracked file, commit it as the base, then edit
   those lines again on a feature branch. Include tabs and Unicode in the text.

Record the revision, machine, browser and results. Save screenshots and follow
[cleanup](../README.md#cleanup).

## Rendering and cancellation

In a fresh browser context on the dev URL, run this in the console. It mounts two wide pages and
leaves a third read pending until the viewport closes. Expect no assertion failures.

```js
const { viewport } = await import('/src/kit/viewport.ts');
const pane = document.createElement('div');
pane.className = 'reviewPane';
pane.style.cssText = 'position:fixed;inset:0;width:800px;height:500px';
document.body.append(pane);
let pending;
const file = { path: 'example.ts', first: 0, pages: [1, 1, 1], kind: 'new', label: 'Added' };
const read = async (index, signal) => {
  if (index === 2) {
    pending = signal;
    return new Promise(() => {});
  }
  return '@@ -0,0 +' + (index + 1) + ' @@\n+' + 'wide line '.repeat(60) + '\n';
};
const view = viewport(
  pane,
  [file],
  read,
  () => {},
  async () => '',
);
try {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const pages = Array.from(pane.querySelectorAll('diffs-container'), (host) =>
    host.shadowRoot.querySelector('pre > code'),
  );
  console.assert(
    pages.length === 2 && pages.every((code) => code.textContent.includes('wide line')),
  );
  pages[0].scrollLeft = 120;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  console.assert(pages[1].scrollLeft === 120);
} finally {
  view.close();
  pane.remove();
}
console.assert(pending.aborted);
```
