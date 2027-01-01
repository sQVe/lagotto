# ADR 0027: Draw the top of the window in the page

**Date**: 2026-12-24\
**Status**: Accepted

## Context

A native title bar takes a row above the code, and shows little that the sidebar does not say.

## Decision

Hide the native title bar in Electron and let the page reach the top edge of the window. Keep the
system's own window buttons and lay them over the page. Let the empty part of the header at the top
left move the window: that of the sidebar, or that of the diff while the sidebar is closed.

## Consequences

The code starts at the top of the window, and the theme covers all of it. The page must keep room
for the window buttons, and the host gives them the height and, outside macOS, the colors of the
page. The window opens before the page has loaded, so the host reads those colors from `theme.css`.

An area that moves the window gets no clicks and no pointer. What has a tooltip, a menu or an action
must be taken out of it, and the window cannot be moved by those parts. The name of the base stays
in it, to leave room for moving the window, so its tooltip does not show in Electron.

## Alternatives considered

The native title bar needs none of this and moves the window everywhere, but costs a row of code and
does not follow the theme.

Drawing the window buttons ourselves would match the theme fully, but they would no longer look and
work like those of the system.
