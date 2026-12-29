import { Effect, Option, Schema } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';

import { ReviewError } from '../review.ts';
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

const describe = (origin: string) =>
  HttpClient.get(origin + '/.well-known/t3/environment').pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(Described)),
    Effect.timeout(longestRequest),
    Effect.option,
  );

const isLink = (text: string) => /^https?:/iu.test(text.trim());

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

  // The code and the sign-in would be readable on the way.
  if (address.protocol !== 'https:' && !isLocal(address)) {
    return yield* new ReviewError({
      message: 'Lagotto only connects to another computer over https. Copy its https link in T3.',
    });
  }

  const found = Option.getOrUndefined(yield* describe(address.origin));

  if (found === undefined) {
    // T3 gives such a link for the computer that it runs on.
    return isLocal(address)
      ? undefined
      : yield* new ReviewError({
          message: 'Lagotto could not reach the computer in this link. Try again.',
        });
  }

  const here = server === undefined ? Option.none() : yield* describe(server);
  const isHere = Option.isSome(here) && here.value.environmentId === found.environmentId;

  return isHere
    ? undefined
    : { id: found.environmentId, name: found.label, origin: address.origin };
});
