import { hash, randomBytes } from 'node:crypto';

import { Effect, Option, Schema } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';

import { ReviewError } from '../review.ts';

const secretLength = 32;
const longestRequest = '10 seconds';

const Addresses = Schema.Struct({
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  registration_endpoint: Schema.String,
  revocation_endpoint: Schema.String,
});

const Client = Schema.Struct({ client_id: Schema.String });

const Token = Schema.Struct({
  access_token: Schema.String,
  /** Read as anything, so that a token that can do more can still be given back. */
  scope: Schema.optionalKey(Schema.Unknown),
});

/** T3 answers with an address to go to, or says that it does not take the code. */
const Approval = Schema.Union([
  Schema.Struct({ redirectTo: Schema.String }),
  Schema.TaggedStruct('AuthMcpApprovalError', {}),
]);

/** T3 wants an address to send its answer to. Lagotto reads the answer itself, so nobody goes there. */
const nowhere = 'http://127.0.0.1:9/';

/** All that the sign-in may do. */
export const readsOnly = 'orchestration:read';

const makeSecret = () => randomBytes(secretLength).toString('base64url');

export const cannotReach: ReviewError = new ReviewError({
  message: 'Lagotto could not reach T3. Try again.',
});

export const cannotForget: ReviewError = new ReviewError({
  message:
    'T3 could not end a sign-in that Lagotto no longer has. It ends by itself within 30 days.',
});

export const refusedCode: ReviewError = new ReviewError({
  message:
    'T3 did not take the code. Each one works once, and only for the computer that you created it for.',
});

const unknownAnswer = new ReviewError({
  message: 'T3 answers in a way that this version of Lagotto does not know.',
});

const read = <A>(request: HttpClientRequest.HttpClientRequest, answer: Schema.Decoder<A>) =>
  HttpClient.execute(request).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap(HttpClientResponse.schemaBodyJson(answer)),
    Effect.timeout(longestRequest),
    Effect.mapError(() => cannotReach),
  );

/** Each answer has to come from the address that Lagotto asked, or the sign-in could go elsewhere. */
const readAddresses = Effect.fn('readAddresses')(function* (origin: string) {
  const found = yield* read(
    HttpClientRequest.get(origin + '/.well-known/oauth-authorization-server'),
    Addresses,
  );

  const isOwn = Object.values(found).every((address) => address.startsWith(origin + '/'));

  return isOwn ? found : yield* cannotReach;
});

/** Gives what T3 trades for a sign-in, once it took the code of the reader. */
const approve = Effect.fnUntraced(
  function* (approving: HttpClientRequest.HttpClientRequest) {
    const response = yield* HttpClient.execute(approving);
    const reading = HttpClientResponse.schemaBodyJson(Approval)(response);
    const answer = yield* Effect.option(reading);

    if (Option.isNone(answer)) {
      return yield* unknownAnswer;
    }

    if ('_tag' in answer.value) {
      return yield* refusedCode;
    }

    const { redirectTo: address } = answer.value;
    const approval = URL.canParse(address) ? new URL(address).searchParams.get('code') : null;

    return approval ?? (yield* unknownAnswer);
  },
  (approving) =>
    approving.pipe(
      Effect.timeout(longestRequest),
      Effect.mapError((error) => (error instanceof ReviewError ? error : cannotReach)),
    ),
);

/** Tells T3 to forget a sign-in. */
export const signOut = Effect.fn('signOut')(
  function* (origin: string, token: string) {
    const { revocation_endpoint: address } = yield* readAddresses(origin);

    yield* HttpClientRequest.post(address).pipe(
      HttpClientRequest.bodyUrlParams({ token }),
      HttpClient.execute,
      Effect.flatMap(HttpClientResponse.filterStatusOk),
    );
  },
  (forgetting) =>
    forgetting.pipe(
      Effect.timeout(longestRequest),
      Effect.mapError(() => cannotForget),
    ),
);

/** T3 gives a code, or a link that ends in one. */
export const codeIn = (text: string): string => {
  const [, code] = /[#&?]token=([^&\s]+)/u.exec(text) ?? [];

  return code ?? text.trim();
};

/**
 * Trades a code that the reader made in T3 for a sign-in that can only read, whatever the code itself
 * allows. Lagotto does here what the page of T3 does when the reader types the code there.
 */
export const signIn = Effect.fn('signIn')(function* (
  origin: string,
  code: string,
): Effect.fn.Return<string, ReviewError, HttpClient.HttpClient> {
  const addresses = yield* readAddresses(origin);
  const verifier = makeSecret();
  const resource = origin + '/mcp';

  const registering = HttpClientRequest.post(addresses.registration_endpoint).pipe(
    HttpClientRequest.bodyJsonUnsafe({
      client_name: 'Lagotto',
      redirect_uris: [nowhere],
      token_endpoint_auth_method: 'none',
    }),
  );

  const { client_id: client } = yield* read(registering, Client);

  const approving = HttpClientRequest.post(origin + '/oauth/mcp/decision').pipe(
    HttpClientRequest.bodyJsonUnsafe({
      authorization: {
        response_type: 'code',
        client_id: client,
        redirect_uri: nowhere,
        code_challenge: hash('sha256', verifier, 'base64url'),
        code_challenge_method: 'S256',
        resource,
      },
      decision: { _tag: 'pairing-code', access: 'read-only', code: codeIn(code) },
    }),
  );

  const approval = yield* approve(approving);

  const exchanging = HttpClientRequest.post(addresses.token_endpoint).pipe(
    HttpClientRequest.bodyUrlParams({
      grant_type: 'authorization_code',
      code: approval,
      redirect_uri: nowhere,
      client_id: client,
      code_verifier: verifier,
      resource,
    }),
  );

  const { access_token: token, scope } = yield* read(exchanging, Token);

  if (scope !== readsOnly) {
    yield* signOut(origin, token);

    return yield* new ReviewError({
      message: 'T3 did not say that Lagotto can only read, so it did not connect.',
    });
  }

  return token;
});
