# Verify Lagotto

Follow [development setup](../docs/development.md#set-up), then run `pnpm run check`. The transport
tests exercise a real WebSocket and a MessageChannel. The desktop journey also checks Electron's
preload, sandbox and window lifecycle. Run it locally on Linux or macOS with a display.

## Journeys

- [Review a branch](journeys/review-branch.md) covers the browser and Electron, file selection,
  scrolling, and a repository error.
- [Review a large branch](journeys/large-review.md) checks distant jumps, selection and memory use.

## Check a page in T3

Start **Dev** in the worktree you want to check. For a fixture, run the journey's command instead.
Read `url` in that worktree's `.lagotto-dev/run.json` after the runner prints it. Open that URL in
T3's preview. With the T3 browser tools, check preview status and open a fresh background tab for
the recorded port. Check the title against the development branch and the review header against the
repository you passed. Check the rendered patch, console and failed requests. Save screenshots
outside the fixture.

To check isolation, start Dev in two worktrees with the same `LAGOTTO_PORT_OFFSET`. Expect different
ports and branch titles. Stop one and reload the other. It should still show its own review.

## Cleanup

Close only the tabs and windows you opened. Stop the runners with Ctrl+C. Check that the run records
are gone, and that the runners left no folder with a file named `snapshot` in the temporary folder.
Remove only the temporary repositories this run created, after saving evidence elsewhere.
