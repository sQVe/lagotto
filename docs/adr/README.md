# Architecture decision records

Use the [project template](./TEMPLATE.md). Record one decision per ADR. Keep each record short
enough to understand the choice and why in one reading.

## Index

### Desktop and rendering

- [0001: Use Electron as the desktop runtime](./0001-desktop-runtime.md)
- [0002: Build the application interface with Effect UI](./0002-effect-ui.md)
- [0003: Support Linux and macOS only](./0003-supported-platforms.md)
- [0004: Render diffs with Pierre Diffs](./0004-diff-renderer.md)
- [0017: Draw the file tree with Pierre Trees](./0017-file-tree.md)
- [0018: Style Lagotto with design tokens in plain CSS](./0018-design-tokens.md)
- [0019: Show every tooltip through one shared tooltip](./0019-shared-tooltip.md)
- [0020: Keep commands and hotkeys in one table](./0020-command-table.md)
- [0021: Draw right-click menus in the window](./0021-right-click-menus.md)
- [0024: Hide whitespace changes where a language ignores them](./0024-hidden-whitespace.md)
- [0027: Draw the top of the window in the page](./0027-window-frame.md)
- [0028: Highlight code with WebAssembly](./0028-code-highlighting.md)
- [0029: Show changes at once and fade only dialogs and other reviews](./0029-motion.md)
- [0030: Keep a closed file closed until the reader opens it](./0030-closed-files.md)
- [0031: Copy the icons we use from Lucide](./0031-lucide-icons.md)
- [0032: Show controls as icons without their names](./0032-icon-controls.md)
- [0038: Separate parts of the window by tone and space](./0038-paper-look.md)
- [0041: Open things in one area beside the diff](./0041-area-beside-the-diff.md)
- [0043: Read files that did not change from the base](./0043-unchanged-files.md)
- [0046: Say in the header of a file that its code has hidden characters](./0046-hidden-characters.md)
- [0047: Go from change to change from the highlighted one](./0047-step-from-highlighted-change.md)
- [0048: Leave repeated edits to text search](./0048-repeated-edits.md)

### Repository access

- [0005: Read local repositories through the installed Git CLI](./0005-git-cli.md)
- [0006: Access GitHub through the installed GitHub CLI](./0006-github-cli.md)
- [0015: Trust the selected checkout as Git does](./0015-checkout-trust.md)
- [0016: Read code structure from syntax trees](./0016-code-structure.md)
- [0026: Review the working tree against the merge base](./0026-compared-changes.md)
- [0052: Read T3 through its tools for other programs](./0052-t3-connection.md)

### AI review

- [0007: Use existing coding agent subscriptions](./0007-agent-subscriptions.md)
- [0008: Start AI reviews inside Lagotto](./0008-in-app-review.md)
- [0009: Give AI reviewers read-only access to the repository](./0009-read-only-review.md)

### UI verification

- [0010: Build repeatable UI scenes with real components and controlled data](./0010-ui-scenes.md)
- [0050: Show our components in our own library page](./0050-ui-library.md)

### Host and development environment

- [0011: Share one review contract across desktop and browser](./0011-review-transports.md)
- [0012: Isolate development servers and Electron state by worktree](./0012-worktree-development.md)
- [0013: Keep repeatable review journeys with disposable repositories](./0013-verification.md)
- [0014: Serve a review from a temporary patch snapshot](./0014-review-snapshot.md)
- [0022: Let the host save the reader's choices](./0022-saved-choices.md)
- [0023: Recognize viewed files and lines by what they change](./0023-viewed-files.md)
- [0025: Read what a repository hides from its default branch](./0025-repository-file.md)
- [0033: List each part of the diff view as a module](./0033-diff-view-modules.md)
- [0034: Recognize commented lines by their code and the code around them](./0034-saved-comments.md)
- [0035: Run the reader's own editor command without a shell](./0035-editor-command.md)
- [0036: Write comments under the lines they are about](./0036-comments-in-the-diff.md)
- [0037: Ask Git now and then what changed](./0037-notice-changes.md)
- [0039: Draw Markdown in the field where it is written](./0039-markdown-field.md)
- [0040: Keep attached files outside the comment, and link to them](./0040-attached-files.md)
- [0045: Compare a review with one that was loaded earlier](./0045-changes-since.md)
- [0049: Start the desktop app from a build](./0049-built-desktop-app.md)
- [0051: Run only affected tests before each commit](./0051-run-affected-tests-before-each-commit.md)

## Retired

| ADR  | Title                                             | Replaced by                      | Last commit |
| ---- | ------------------------------------------------- | -------------------------------- | ----------- |
| 0042 | Find similar edits by the words that were swapped | [0048](./0048-repeated-edits.md) | `77551917`  |
