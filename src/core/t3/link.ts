import { Effect, Option, Schema } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';

import { ReviewError } from '../review.ts';
import { findLinked } from './linked.ts';
import { isLocal } from './server.ts';

/** A computer that a link from T3 leads to. */
export const Computer = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Where its T3 answers. */
  origin: Schema.String,
});

const Described = Schema.Struct({ environmentId: Schema.String, label: Schema.String });

const longestRequest = '10 seconds';

/** Nobody can read a code or a sign-in on the way there. */
const isPrivate = (address: URL) => address.protocol === 'https:' || isLocal(address);

const describe = (origin: string) =>
  HttpClient.get(origin + '/.well-known/t3/environment').pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Described)),
    Effect.timeout(longestRequest),
    Effect.option,
  );

/** Whether a reader pasted a link, and not only the code of one. */
export const isLink = (text: string): boolean => /^https?:/iu.test(text.trim());

/** The address in a link from T3. The page of T3 on the web gets it as `host`. */
const addressIn = (text: string): URL | undefined => {
  const link = URL.parse(text.trim());

  if (link === null) {
    return undefined;
  }

  const host = link.searchParams.get('host');

  if (host === null) {
    return link;
  }

  const address = host.includes('://') ? host : 'https://' + host;

  return URL.parse(address) ?? undefined;
};

/** Finds the other computer that a link is for, or nothing for a code or a link of this one. */
export const findComputer = Effect.fn('findComputer')(function* (
  text: string,
  /** The T3 on this computer, if it runs. */
  server: string | undefined,
): Effect.fn.Return<typeof Computer.Type | undefined, ReviewError, HttpClient.HttpClient> {
  if (!isLink(text)) {
    return undefined;
  }

  const address = addressIn(text);

  if (address === undefined) {
    return yield* new ReviewError({ message: 'This link is damaged. Copy it again in T3.' });
  }

  if (address.origin === server) {
    return undefined;
  }

  const found = Option.getOrUndefined(yield* describe(address.origin));
  const here = server === undefined ? Option.none() : yield* describe(server);

  const isHere =
    found !== undefined && Option.isSome(here) && here.value.environmentId === found.environmentId;

  // Its code goes to the address that T3 has on this computer, and not over the network.
  if (isHere) {
    return undefined;
  }

  if (!isPrivate(address)) {
    return yield* new ReviewError({
      message:
        'Lagotto only connects to another computer over https. Copy only the code in T3, and paste it here.',
    });
  }

  if (found === undefined) {
    // T3 gives such a link for the computer that it runs on.
    return isLocal(address)
      ? undefined
      : yield* new ReviewError({
          message: 'Lagotto could not reach the computer in this link. Try again.',
        });
  }

  return { id: found.environmentId, name: found.label, origin: address.origin };
});

/** Finds the computers that a code without an address can be for. */
export const findCandidates: Effect.Effect<
  {
    readonly answering: readonly (typeof Computer.Type)[];
    /** The names of those that did not answer. */
    readonly silent: readonly string[];
  },
  ReviewError,
  HttpClient.HttpClient
> = Effect.gen(function* () {
  const linked = (yield* findLinked).filter(({ origin }) => {
    const address = URL.parse(origin);

    return address !== null && isPrivate(address);
  });

  if (linked.length === 0) {
    return yield* new ReviewError({
      message:
        'T3 on this computer has no https address of another computer. Link that computer in T3 first, or paste a whole https link.',
    });
  }

  // Another program can answer there now, and must not get the code.
  const answering = yield* Effect.filter(
    linked,
    ({ id, origin }) =>
      Effect.map(
        describe(origin),
        (found) => Option.isSome(found) && found.value.environmentId === id,
      ),
    { concurrency: 'unbounded' },
  );

  const reached = new Set(answering.map(({ id }) => id));
  const missed = linked.filter(({ id }) => !reached.has(id));

  return { answering, silent: Array.from(new Set(missed.map(({ name }) => name))) };
});
