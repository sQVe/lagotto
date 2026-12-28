import { Effect } from 'effect';

import type { Expression } from './arguments.ts';
import type { Argument } from './mutations.ts';
import { receives } from './mutations.ts';
import type { Link } from './reading.ts';
import type { Binding, Position } from './scopes.ts';

export type Stop = number | 'value' | 'forwarded' | 'caller' | 'parameter';

export interface Target {
  readonly path: string;
  readonly binding: Binding;
  readonly from?: string;
}

export interface Place extends Position {
  readonly path: string;
}

export interface Call {
  path: string;
  args: Expression[];
}

type Result = { definition: Place; passedIn?: Place } | 'missing' | undefined;

const uncertain = (binding: Binding) =>
  binding.reassigned === true || binding.definitions.length !== 1 || !binding.meanings.has('value');

export const passedName = <E, R>(
  follow: (path: string, link: Link) => Effect.Effect<Target | undefined, E, R>,
  callers: (owner: Target) => Effect.Effect<Call[] | undefined, E, R>,
): ((
  target: Target,
) => Effect.Effect<{ definition: Place; passedIn: Place } | { stopped: Stop }, E, R>) =>
  Effect.fnUntraced(function* (target: Target) {
    const reason: { stopped: Stop } = { stopped: 'value' };
    let remaining = 256;
    const followed = new Set<readonly Expression[]>();

    const checkCall = Effect.fnUntraced(function* (
      path: string,
      use: Argument,
      keys: readonly string[],
    ): Effect.fn.Return<boolean, E, R> {
      const { callee } = use;
      const [key] = keys;

      if (Array.isArray(callee.call) && followed.has(callee.call)) {
        return false;
      }

      if (!callee.link || --remaining < 0) {
        return true;
      }

      const owner = yield* follow(path, callee.link);
      const slots = owner?.binding.slots;

      if (!owner || !slots || uncertain(owner.binding)) {
        return true;
      }

      for (const slot of slots) {
        if (receives(slot, use, key) && (yield* mayChange(owner.path, slot.binding, keys))) {
          return true;
        }
      }

      return false;
    });

    const mayChange = Effect.fnUntraced(function* (
      path: string,
      binding: Binding,
      keys: readonly string[],
    ): Effect.fn.Return<boolean, E, R> {
      if (uncertain(binding)) {
        return true;
      }

      const [key] = keys;

      if (key === undefined) {
        return false;
      }

      if (binding.propertiesChanged === true) {
        return true;
      }

      for (const use of binding.supplied ?? []) {
        // Passing obj.run can change properties of run, but cannot replace obj.run.
        const readsInside = keys.length > 1 && use.member === key;

        if (use.member !== undefined && !readsInside) {
          continue;
        }

        if (yield* checkCall(path, use, keys)) {
          return true;
        }
      }

      return false;
    });

    const argument = Effect.fnUntraced(function* (
      file: string,
      part: NonNullable<Binding['parameter']>,
      keys: readonly string[],
      hops: number,
    ): Effect.fn.Return<Result, E, R> {
      if (part === 'unknown' || hops >= 2) {
        reason.stopped = 'parameter';

        return undefined;
      }

      if (uncertain(part.owner)) {
        reason.stopped = 'caller';

        return undefined;
      }

      const calls = yield* callers({ path: file, binding: part.owner });
      const [call] = calls ?? [];

      if (!call || calls?.length !== 1) {
        reason.stopped = hops > 0 ? 'forwarded' : (calls?.length ?? 'caller');

        return undefined;
      }

      // The argument is read before this call can change it.
      followed.add(call.args);

      return yield* resolve(call.path, call.args[part.index], [part.key, ...keys], hops + 1);
    });

    const select = Effect.fnUntraced(function* (
      path: string,
      value: Extract<Expression, { fields: unknown }>,
      keys: readonly string[],
      hops: number,
    ): Effect.fn.Return<Result, E, R> {
      const [key, ...rest] = keys;

      if (key === undefined) {
        return undefined;
      }

      // The last property wins. Only a known absence lets an earlier one through.
      for (const field of value.fields.toReversed()) {
        if ('spread' in field) {
          const result = yield* resolve(path, field.spread, keys, hops);

          if (result !== 'missing') {
            return result;
          }
        } else if (field.key === key) {
          const result = yield* resolve(path, field.value, rest, hops);

          if (result === undefined || result === 'missing') {
            return undefined;
          }

          return rest.length > 0
            ? result
            : { definition: result.definition, passedIn: { path, ...field.at } };
        }
      }

      return 'missing';
    });

    const linked = Effect.fnUntraced(function* (
      path: string,
      value: { link: Link } | { call: Link },
      keys: readonly string[],
      hops: number,
    ): Effect.fn.Return<Result, E, R> {
      const [key] = keys;
      const link = 'call' in value ? value.call : value.link;
      const found = yield* follow(path, link);

      if (!found || found.from !== undefined) {
        return undefined;
      }

      const { binding, path: file } = found;

      if (yield* mayChange(file, binding, keys)) {
        return undefined;
      }

      if ('call' in value) {
        if (key === undefined) {
          return undefined;
        }

        return yield* resolve(file, binding.result, keys, hops);
      }

      if (binding.parameter !== undefined) {
        return yield* argument(file, binding.parameter, keys, hops);
      }

      const member = binding.source && 'object' in binding.source;

      if (key !== undefined || member === true) {
        return yield* resolve(file, binding.source, keys, hops);
      }

      const [at] = binding.definitions;

      return at && { definition: { path: file, ...at } };
    });

    const resolve = Effect.fnUntraced(function* (
      path: string,
      value: Expression,
      keys: readonly string[],
      hops: number,
    ): Effect.fn.Return<Result, E, R> {
      if (!value || --remaining < 0) {
        return undefined;
      }

      const [key] = keys;

      if ('method' in value) {
        return key !== undefined ? undefined : { definition: { path, ...value.method } };
      }

      if ('object' in value) {
        return yield* resolve(path, value.object, [value.key, ...keys], hops);
      }

      if ('fields' in value) {
        return yield* select(path, value, keys, hops);
      }

      return yield* linked(path, value, keys, hops);
    });

    if (uncertain(target.binding)) {
      return { stopped: 'parameter' } as const;
    }

    const result = yield* resolve(target.path, { link: { binding: target.binding } }, [], 0);

    if (result === undefined || result === 'missing' || !result.passedIn) {
      return reason;
    }

    const { definition, passedIn } = result;

    const same =
      definition.path === passedIn.path &&
      definition.line === passedIn.line &&
      definition.start === passedIn.start;

    return same ? reason : { definition, passedIn };
  });
