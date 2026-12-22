# ADR 0016: Read code structure from syntax trees

**Date**: 2026-12-22\
**Status**: Accepted

## Context

A reviewer needs to know where a changed name is defined and used, including in files outside the
diff. Text search finds the same word in comments, strings and unrelated code. The branch under
review may not build, and its dependencies may not be installed.

## Decision

Parse source files with Tree-sitter and link names with our own rules for scopes and relative
imports. Add these rules one language at a time, starting with TypeScript and JavaScript. Mark a
name that the rules cannot link as unknown and never guess. Use text search where a language has no
rules.

## Consequences

Name links need no project setup and run no project code. They work on a branch that does not build.
Reviewers and AI reviews can use the same links.

The rules do not infer types, so a member reached through an object often stays unknown. Each
language needs its own rules and a comparison with its language server. We also ship and update a
grammar for each language.

## Alternatives considered

A language server resolves types and gives more complete answers. It needs a server for each
language, often needs installed dependencies, and some servers load plugins from the project.

Text search alone works in every language but leaves the reviewer to sort out unrelated matches.

The `sem` command-line tool extracts changed functions with Tree-sitter in many languages. We would
have to ship a separate program, and its documentation does not say how it links names.
