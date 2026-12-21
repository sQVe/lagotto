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
4. Collapse long.txt from its sticky header. Select it in the sidebar to expand it again. Jump back
   to README.md and check that the original diff is visible at the top.
5. Stop each runner and restart it with an empty temporary directory outside a repository. Expect a
   visible “This path is not a Git repository” error.

Follow [cleanup](../README.md#cleanup), including the empty directory.
