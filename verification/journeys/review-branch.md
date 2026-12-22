# Review a branch

Create a disposable repository with `pnpm fixture`. Use the printed absolute path for both commands,
in separate terminals.

```sh
pnpm dev --repo <path>
pnpm dev:desktop --repo <path>
```

Open the [T3 preview](../README.md#check-a-page-in-t3). Repeat these checks in both windows.

1. Expect `feature` against `main` and five files. The first diff shows `Committed` and
   `Working tree` added to README.md. Save a screenshot.
2. Scroll past README.md and check that the sidebar follows. Select guide.md and check the rename
   from manual.md. Select src/main.ts and look for `export const count = 1;`. Select notes draft.txt
   and check the untracked line `Untracked`.
3. Select long.txt. Drag from Line 3 down the added side. Keep the button pressed, scroll past the
   first screen, then extend through Line 58. Check that the selection still starts at Line 3, ends
   at Line 58 and includes no gutter numbers. Save a screenshot. Scroll to Line 2000.
4. Scroll with the pointer over the docked header. Focus its title and use Page Down. Select a few
   words, collapse long.txt from the docked header and reopen it. The selection should be clear.
   Collapse it again. Select it in the sidebar to expand it again. Jump back to README.md and check
   that the original diff is visible at the top.
5. Stop each runner and restart it with an empty temporary directory outside a repository. Expect a
   visible “This path is not a Git repository” error.

Follow [cleanup](../README.md#cleanup), including the empty directory.

## Follow the system theme

Use a repository whose changes include code with a changed word in a comment and in a string, and a
Markdown file. In Electron, change the system theme. In a browser, emulate `prefers-color-scheme`.

1. Scroll into a diff, select a few lines and switch the theme. Expect the whole window to change at
   once: the top bar, files, code, changed words and scrollbars. The scroll position and the
   selection should stay, and no element in the diff should be replaced.
2. Read the computed text and background colors on a changed word in both themes. Expect the
   `--color-syntax-*` and `--color-code-*-word` values from `theme.css` for that theme, and at least
   4.5:1 between them.
3. Repeat the switch on rendered Markdown and on Settings. Save a screenshot of each theme.
4. Check that text renders in IBM Plex Sans and code in IBM Plex Mono with the network offline.
5. In Electron, resize the window after the switch. The edge should not flash the old background.

## Review Markdown

In a fresh disposable repository, commit a README.md on main with a heading, a paragraph, a list
with a link, 250 numbered paragraphs separated by blank lines, a fenced code sample and an HTML
comment. Include a remote image with a disposable URL. On a feature branch change one word near each
end, the link destination and the comment. Run both hosts as above.

1. With a fresh profile, check that Rendered shows the old word struck through and the new word
   underlined. Verify Source in the header indicates hidden edits. Check the network log for zero
   image requests. On a fresh load, tab from the file title to Source while Rendered is loading.
   Wait for the preview, press Enter and check that Source opens with the exact edits. Switch back
   to Rendered and scroll into the next file before loading finishes. The dock should stay on that
   file. With an earlier file docked, expand context in a Markdown file below it. The dock and
   scroll position should stay put.
2. Return to Rendered. Modify the working file without reloading. Expand from each end, then open
   the whole gap. Expect the original snapshot. Check that the header stays put and only nearby
   paragraphs are mounted. Drag between partial words across the gap and copy in a disposable
   clipboard. Check the text in both directions, excluding controls. Scroll down and fold context.
   If the file now fits, its first row should sit directly below the dock. Repeat by switching from
   a lower source hunk to Rendered. Check that the top remains reachable when a loading page
   measures shorter than estimated.
3. Open Settings, choose Source and return to the review. Check that the selected file and scroll
   position stay the same. Reload to check the default. Switch just this file to Rendered and reload
   again. Expect Source. Restore the original preference.
4. Add an oversized Markdown document to the large branch journey. Check for an explicit source
   fallback, distant jumps and bounded mounted rows. Follow [cleanup](../README.md#cleanup).
