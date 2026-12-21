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
   pins, and the pre-commit hook that runs the full check.
6. Commit `pnpm-lock.yaml` with each dependency change. CI runs `pnpm install --frozen-lockfile`.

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
4. `vp test`
5. `pnpm run --if-present "/^check:layer:/"`: the checks that layers add as `check:layer:<layer>`
   scripts
6. `stomme check`

Fix style and format problems with `pnpm run style:fix`.

## Record a change

Read [the changeset guide](../.changeset/README.md) before you change the app in `src`.
