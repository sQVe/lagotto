import { Effect, Schema } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';

import { ReviewError } from '../review.ts';

const longestRequest = '10 seconds';
const success = 200;

/** All that a sign-in may do. */
const readsOnly = 'orchestration:read';

const Token = Schema.Struct({ access_token: Schema.String, scope: Schema.String });

const cannotReach = new ReviewError({ message: 'Lagotto could not reach T3. Try again.' });

const refusedCode = new ReviewError({
  message:
    'T3 did not take the code. Each one works once, and only for the computer that you created it for.',
});

/** T3 gives a code, or a link that ends in one. */
const codeIn = (text: string): string => {
  const [, code] = /[#&?]token=([^&\s]+)/u.exec(text) ?? [];

  return code ?? text.trim();
};

/** Trades a code for a sign-in that can only read, whatever the code itself allows. */
export const signIn = (
  origin: string,
  code: string,
): Effect.Effect<string, ReviewError, HttpClient.HttpClient> =>
  HttpClientRequest.post(origin + '/oauth/token').pipe(
    HttpClientRequest.bodyUrlParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: codeIn(code),
      subject_token_type: 'urn:t3:params:oauth:token-type:environment-bootstrap',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      scope: readsOnly,
      client_label: 'Lagotto',
    }),
    HttpClient.execute,
    Effect.timeout(longestRequest),
    Effect.mapError(() => cannotReach),
    Effect.flatMap((response) =>
      HttpClientResponse.schemaBodyJson(Token)(response).pipe(
        Effect.filterOrFail(({ scope }) => response.status === success && scope === readsOnly),
        Effect.timeout(longestRequest),
        Effect.mapError(() => refusedCode),
      ),
    ),
    Effect.map(({ access_token: token }) => token),
  );
