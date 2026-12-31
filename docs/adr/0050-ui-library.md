# ADR 0050: Show our components in a library page

**Date**: 2026-12-28\
**Status**: Accepted

## Context

Our controls share tokens and wrappers, but a state such as disabled, or a name that is too long,
shows only in the right review. The owner and agents need one place to judge a component in all its
states, in light and dark.

## Decision

Show them on the page of `@sqve/stomme-ui-library`, which our projects share. Only the development
server shows it. It draws the real components with the styles of the app. Examples stand beside
their component in `*.cases.ts`, and each says what a person must see. The page finds them by that
name, so there is no list to keep. It reads the design tokens from the style files for the same
reason. `tools/uiLibrary` holds only what the page needs from this app.

`pnpm check:ui` opens every example in a real browser, in light and dark, and looks for errors, cut
text and accessibility faults. It is a command and a CI job of its own, because the checks before
each commit must not need a browser. CI also shows each example that looks different from the base
of a pull request. It never fails on a difference, because only a person can tell whether a new look
is right.

The library starts with the components that a person looks at most. It may leave some out.

## Consequences

A person can judge a change to a control without the right repository at hand, and point at the
state that is wrong. The page itself is maintained in stomme, so a change to it needs a release
there. The examples have made-up data, so they cannot replace the [scenes](./0010-ui-scenes.md) and
journeys, which show how the parts work together.

If nobody uses the page to decide how something looks, delete it.

## Alternatives considered

A page of our own would copy what our other projects also need. Storybook has only a very young
adapter for Effect UI and would bring many packages. Mocked pictures would go out of date. A page
inside the app would ship to people who have no use for it.
