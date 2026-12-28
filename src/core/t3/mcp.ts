import { Effect, Option, Schema } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';

export type Failure = SignInEnded | T3Unreachable;

/** Asks one of the tools that T3 has for other programs. */
export type Ask = <A>(
  tool: string,
  answer: Schema.Decoder<A>,
  args?: Readonly<Record<string, unknown>>,
) => Effect.Effect<A, Failure>;

interface Message {
  readonly id?: number;
  readonly method: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

/** T3 no longer takes the sign-in. */
class SignInEnded extends Schema.TaggedError<SignInEnded, { readonly brand: unique symbol }>()(
  'SignInEnded',
  {},
) {}

/** T3 does not answer, or in a way that Lagotto does not know. */
class T3Unreachable extends Schema.TaggedError<T3Unreachable, { readonly brand: unique symbol }>()(
  'T3Unreachable',
  {},
) {}

const protocol = '2025-06-18';
const unauthorized = 401;
const redirected = 300;
const sessionHeader = 'mcp-session-id';

const Reply = Schema.fromJsonString(
  Schema.Struct({
    result: Schema.optionalKey(
      Schema.Struct({
        isError: Schema.optional(Schema.Boolean),
        structuredContent: Schema.optional(Schema.Unknown),
      }),
    ),
  }),
);

const eventStart = 'data:';

/** The message in an answer, which T3 may send as the last event of a stream. */
const messageIn = (text: string) => {
  const events = text.split('\n').filter((line) => line.startsWith(eventStart));

  return events.at(-1)?.slice(eventStart.length) ?? text;
};

const failed = new T3Unreachable();

/** What T3 answers. It reports its own errors in the message, not in the status. */
const resultIn = (text: string) => {
  const decoded = Schema.decodeOption(Reply)(messageIn(text));
  const reply = Option.getOrUndefined(decoded);

  return reply?.result && reply.result.isError !== true
    ? Effect.succeed(reply.result)
    : Effect.fail(failed);
};

/** Opens a connection to the tools of T3 with a sign-in. */
export const connectTo = Effect.fn('connectTo')(function* (
  address: string,
  token: string,
): Effect.fn.Return<Ask, Failure, HttpClient.HttpClient> {
  const client = yield* HttpClient.HttpClient;

  const send = (message: Message, session: string | undefined) =>
    HttpClientRequest.post(address).pipe(
      HttpClientRequest.bearerToken(token),
      HttpClientRequest.setHeaders({
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': protocol,
        ...(session !== undefined && { [sessionHeader]: session }),
      }),
      HttpClientRequest.bodyJsonUnsafe({ jsonrpc: '2.0', ...message }),
      client.execute,
      Effect.flatMap((response) =>
        Effect.gen(function* () {
          if (response.status === unauthorized) {
            return yield* new SignInEnded();
          }

          if (response.status >= redirected) {
            return yield* failed;
          }

          return { session: response.headers[sessionHeader], text: yield* response.text };
        }),
      ),
      Effect.catchTag('HttpClientError', () => Effect.fail(failed)),
      Effect.timeoutOrElse({ duration: '10 seconds', orElse: () => Effect.fail(failed) }),
    );

  const opened = yield* send(
    {
      id: 0,
      method: 'initialize',
      params: {
        protocolVersion: protocol,
        capabilities: {},
        clientInfo: { name: 'lagotto', version: '1' },
      },
    },
    undefined,
  );

  const { session } = opened;

  yield* resultIn(opened.text);
  yield* send({ method: 'notifications/initialized' }, session);

  let asked = 0;

  return (tool, answer, args = {}) =>
    Effect.gen(function* () {
      asked += 1;

      const { text } = yield* send(
        { id: asked, method: 'tools/call', params: { name: tool, arguments: args } },
        session,
      );

      const { structuredContent } = yield* resultIn(text);

      return yield* Schema.decodeUnknownEffect(answer)(structuredContent).pipe(
        Effect.mapError(() => failed),
      );
    });
});
