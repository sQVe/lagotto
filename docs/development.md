# Development

## Set up

1. Install [mise](https://mise.jdx.dev).
2. Run `mise trust mise.toml` after you open `mise.toml` and check the tools it pins. The command
   marks the file as trusted, so mise reads it.
3. Run `mise install`. It installs the Node and pnpm that `mise.toml` pins. Activate mise in your
   shell, or start each later command with `mise exec --`, so that shell finds them.
4. For each layer in `layers` in `stomme.toml`, complete any machine prerequisites in
   `docs/<layer>.md` when that file exists. Some layers require tools that `mise install` does not
   install on every platform, and `pnpm install` can fail without them.
5. Run `pnpm install`. It installs the `stomme` CLI with the other packages that `package.json`
   pins, and the [commit hooks](#what-a-commit-checks).
6. Commit `pnpm-lock.yaml` with each dependency change. CI runs `pnpm install --frozen-lockfile`.

## Run the app

Install Git and use Linux or macOS. Run `pnpm dev` for the browser or `pnpm dev:desktop` for
Electron. The T3 actions **Dev** and **Desktop** do the same with the worktree of the thread, and T3
stops them when the thread settles. The desktop command needs a graphical session and downloads
Electron on its first run.

The page does not reload by itself when the code or the styles of Lagotto change, because that would
cut off a comment that somebody is writing. A change to an HTML file or to `vite.config.ts` still
reloads it. Reload the page in the browser to see new code, and restart the desktop app. Restart
both after editing host code.

To read reviews rather than change Lagotto, run `pnpm start`. It opens the desktop app much sooner,
from a build that it makes once for each commit. It takes `--repo` too, and shares its lock and
window state with `pnpm dev:desktop`, so only one of them runs in a checkout. `pnpm build` makes the
build without starting the app, and only while neither of them runs.

Run `pnpm start --open <folder>` to show a folder in the Lagotto that is open, or in a new one. To
open the worktree of a T3 thread, add an action to its project in T3 with this command, where
`<lagotto>` is the checkout that you run Lagotto from:

```sh
pnpm --dir <lagotto> start --open "$PWD"
```

T3 runs an action on the computer of the thread, so this works for threads on the computer that
shows Lagotto. Use Ctrl+O in Lagotto for the others. What a Lagotto started this way prints is in
`.lagotto-dev/open.log`.

Both commands open the review that you were in last. Pass `--repo <path>`, or `--repo .` for the
current worktree, to review a checkout and leave alone where you were in your own reviews. Do so for
every check of a change. Only the desktop app can open a project by itself. Lagotto compares the
working tree with the merge base of HEAD and the default branch from `origin/HEAD`, falling back to
local `main`. Press R to load newer changes.

The browser runner prints a loopback URL and writes it to `.lagotto-dev/run.json`. Open that URL in
T3's preview. Both runners share your saved choices with every other checkout. Set `XDG_DATA_HOME`
and `XDG_CONFIG_HOME` to empty folders to keep a run apart. The desktop runner writes
`.lagotto-dev/desktop.json` and keeps Electron state under `.lagotto-dev/userData`. The development
branch appears in the title even when reviewing another repository. Ports start at 18000 plus a
worktree-specific offset. Set `LAGOTTO_PORT_OFFSET=42` to try 18042 first. Occupied ports advance
within 18000–20999.

Run **Fixture** or `pnpm fixture` for a disposable repository with known changes. Pass its printed
path to either runner. See [verification](../verification/README.md) for the journey and cleanup.

## See the components

Run `pnpm dev` and open `/ui-library/` at the address that it prints. Pick a component to see it in
all its states. You can use each one, and Reset brings back how it began. Press the name of a state
to see it alone. A script can read `/ui-library/list.json`, which names every example.

To add a component, put its examples beside it in `<component>.cases.ts`. Then run `pnpm check:ui`,
which opens every example in a browser and looks for errors, cut text and accessibility faults. It
uses Chromium or Google Chrome from the `PATH`, or the browser that `CHROMIUM_PATH` names.
[ADR 0050](adr/0050-ui-library.md) says why the page exists.

Run `pnpm compare:ui <folder> build/ui-changes.html` to see what a change does to the look. The
folder is another checkout with its packages installed. The page shows each example that looks
different, before and after. CI does the same for each pull request.

## Update a branch

Run `git fetch origin` and `git rebase origin/main` to bring a branch up to date. During a merge,
Stomme can flag tests already removed on `main` because Git still points to the first parent when
the hook runs. Rebasing gives Stomme the updated baseline.

## Run the full check

Run the full check before you finish a change:

```sh
pnpm run check
```

The check runs these steps in order and stops at the first step that fails:

1. `pnpm run typecheck`: `tsc --noEmit`, or the type checker a layer sets in its place
2. `stomme-style`
3. `vp fmt --check`
4. `pnpm run css:check`: Stylelint checks the styles against the [design system](design-system.md)
5. `knip` checks for unused files, exports and dependencies
6. `pnpm run --if-present "/^check:layer:/"`: the checks that layers add as `check:layer:<layer>`
   scripts
7. `stomme check`
8. `vp test`

`pnpm run check:static` runs every step except the tests.

Fix style and format problems with `pnpm run style:fix`.

### What a commit checks

Each commit runs `pnpm run check:static` and only the tests its staged changes affect
([ADR 0051](adr/0051-run-affected-tests-before-each-commit.md)). CI runs the full check on each PR.

When a test reads a file from the checkout or starts a program from it, declare the file with
`import.meta.glob` in that test, as `tests/designSystem.test.ts` does. Otherwise a commit that
changes the file does not run the test.

## Record a change

Read [the changeset guide](../.changeset/README.md) before you change the app in `src`.
