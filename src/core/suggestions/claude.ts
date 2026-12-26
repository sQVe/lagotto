import { Effect, Option, Schema, Stream } from 'effect';
import type { FileSystem } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { plainText } from '../plainText.ts';
import { programsOutside } from '../programs.ts';
import { ReviewError } from '../review.ts';

/** With one of these, Claude Code can bill something else than the reader's plan. */
const otherBills = {
  ANTHROPIC_API_KEY: undefined,
  ANTHROPIC_AUTH_TOKEN: undefined,
  CLAUDE_CODE_USE_BEDROCK: undefined,
  CLAUDE_CODE_USE_VERTEX: undefined,
  CLAUDE_CODE_USE_FOUNDRY: undefined,
};

const flags = [
  '--print',
  '--model',
  'sonnet',
  // No instructions, hooks, settings or servers of the repository, which the branch decides.
  '--safe-mode',
  '--restricted',
  '--strict-mcp-config',
  '--tools',
  'Read,Grep,Glob',
  '--permission-prompts',
  'none',
  '--no-session-persistence',
  // The reader's own settings change the shape of the other formats.
  '--output-format',
  'stream-json',
  '--verbose',
];

const Started = Schema.Struct({
  type: Schema.Literal('system'),
  subtype: Schema.Literal('init'),
  apiKeySource: Schema.String,
});

const Ended = Schema.Struct({
  type: Schema.Literal('result'),
  is_error: Schema.Boolean,
  result: Schema.optionalKey(Schema.String),
  structured_output: Schema.optionalKey(Schema.Unknown),
  api_error: Schema.optionalKey(Schema.NullOr(Schema.String)),
  api_error_status: Schema.optionalKey(Schema.NullOr(Schema.Int)),
});

const Message = Schema.fromJsonString(Schema.Union([Started, Ended]));

const readMessage = Schema.decodeUnknownOption(Message);

const messageLimit = 200;
const unauthorized = 401;

const signedOut = 'Claude Code is not signed in. Run claude in a terminal, sign in and try again.';

const usesKey =
  'Claude Code is signed in with an API key, which costs extra. Sign in with your Claude plan and try again.';

const noAnswer = 'Claude Code stopped without an answer. Try again.';

const readEnd = (ended: typeof Ended.Type) => {
  const { result = '', api_error: fault, api_error_status: status } = ended;

  if (!ended.is_error) {
    return Effect.succeed(ended.structured_output);
  }

  if (fault === 'no_credential' || status === unauthorized) {
    return Effect.fail(new ReviewError({ message: signedOut }));
  }

  const said = plainText(result.trim(), messageLimit);
  const message = said === '' ? noAnswer : 'Claude Code could not answer. It says: ' + said;

  return Effect.fail(new ReviewError({ message }));
};

/**
 * Asks Claude Code one question about a checkout, which it can read and not change. It uses the
 * reader's own sign-in. Interrupting this stops it.
 */
export const askClaude: (
  root: string,
  question: string,
  schema: string,
) => Effect.Effect<
  unknown,
  ReviewError,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> = Effect.fn('askClaude')(
  function* (root: string, question: string, schema: string) {
    const programs = yield* programsOutside(root);
    const program = yield* programs.find('claude');

    if (program === undefined) {
      return yield* new ReviewError({
        message: 'Claude Code is missing. Install it, sign in and restart Lagotto.',
      });
    }

    const child = yield* ChildProcess.make(program, [...flags, '--json-schema', schema], {
      cwd: root,
      extendEnv: true,
      env: { ...otherBills, CLAUDECODE: undefined, PATH: programs.path },
      stdin: Stream.encodeText(Stream.make(question)),
      stderr: 'ignore',
      forceKillAfter: '2 seconds',
    }).pipe(
      Effect.mapError(() => new ReviewError({ message: 'Claude Code did not start. Try again.' })),
    );

    const ended = yield* child.stdout.pipe(
      Stream.decodeText,
      Stream.splitLines,
      Stream.map((line) => readMessage(line)),
      Stream.filter(Option.isSome),
      Stream.map(({ value }) => value),
      Stream.mapError(() => new ReviewError({ message: noAnswer })),
      Stream.tap((message) =>
        message.type === 'system' && message.apiKeySource !== 'none'
          ? Effect.fail(new ReviewError({ message: usesKey }))
          : Effect.void,
      ),
      Stream.filter((message) => message.type === 'result'),
      Stream.runHead,
    );

    return yield* Option.match(ended, {
      onNone: () => Effect.fail(new ReviewError({ message: noAnswer })),
      onSome: readEnd,
    });
  },
  Effect.scoped,
  Effect.timeoutOrElse({
    duration: '5 minutes',
    orElse: () =>
      Effect.fail(
        new ReviewError({
          message: 'Claude Code took more than 5 minutes, so Lagotto stopped it. Try fewer files.',
        }),
      ),
  }),
);
