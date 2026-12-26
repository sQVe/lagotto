import { Effect, FileSystem, Option, Schema, Stream } from 'effect';
import { ChildProcess } from 'effect/process';
import type { ChildProcessSpawner } from 'effect/process';

import { plainText } from '../plainText.ts';
import { programsOutside } from '../programs.ts';
import { ReviewError } from '../review.ts';

/**
 * No instructions, hooks or servers of the repository, which the branch decides, and no settings.
 * Settings can choose the account, so asking about the account needs these too.
 */
const isolated = ['--safe-mode', '--restricted'];

const flags = [
  ...isolated,
  '--print',
  '--model',
  'sonnet',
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

const Account = Schema.Struct({
  loggedIn: Schema.Boolean,
  authMethod: Schema.String,
  apiProvider: Schema.String,
});

const Ended = Schema.Struct({
  type: Schema.Literal('result'),
  is_error: Schema.Boolean,
  result: Schema.optionalKey(Schema.String),
  structured_output: Schema.optionalKey(Schema.Unknown),
  api_error: Schema.optionalKey(Schema.NullOr(Schema.String)),
  api_error_status: Schema.optionalKey(Schema.NullOr(Schema.Int)),
});

const accountText = Schema.fromJsonString(Account);
const endedText = Schema.fromJsonString(Ended);
const readAccount = Schema.decodeUnknownOption(accountText);
const readEnded = Schema.decodeUnknownOption(endedText);

/** The ways to sign in that use a plan. Others are billed for each use. */
const plans = new Set(['claude.ai', 'oauth_token']);

const messageLimit = 200;
const unauthorized = 401;

const signedOut = 'Claude Code is not signed in. Run claude in a terminal, sign in and try again.';

const otherBill =
  'Claude Code is set up with an account that is billed for each use. Sign in with your Claude plan and try again.';

const noAnswer =
  'Claude Code stopped without an answer. Check that it is up to date and try again.';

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

const start = (
  program: string,
  args: readonly string[],
  { path, folder, input = '' }: { path: string; folder: string; input?: string },
) =>
  ChildProcess.make(program, args, {
    cwd: folder,
    extendEnv: true,
    env: {
      ANTHROPIC_API_KEY: undefined,
      ANTHROPIC_AUTH_TOKEN: undefined,
      CLAUDECODE: undefined,
      PATH: path,
    },
    stdin: Stream.encodeText(Stream.make(input)),
    stderr: 'ignore',
    forceKillAfter: '2 seconds',
  });

/** Fails unless Claude Code would use the reader's plan. */
const checkAccount = Effect.fn('checkAccount')(function* (
  program: string,
  where: { path: string; folder: string },
) {
  const child = yield* start(program, [...isolated, 'auth', 'status', '--json'], where);
  const output = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString);
  const account = Option.getOrUndefined(readAccount(output));

  if (account === undefined) {
    return yield* new ReviewError({ message: noAnswer });
  }

  if (!account.loggedIn) {
    return yield* new ReviewError({ message: signedOut });
  }

  if (account.apiProvider !== 'firstParty' || !plans.has(account.authMethod)) {
    return yield* new ReviewError({ message: otherBill });
  }

  return undefined;
}, Effect.scoped);

/**
 * Asks Claude Code one question about a checkout, which it can read and not change. It uses the
 * reader's own plan. Interrupting this stops it.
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
    const files = yield* FileSystem.FileSystem;
    const { path, find } = yield* programsOutside(root);
    const program = yield* find('claude');

    if (program === undefined) {
      return yield* new ReviewError({
        message: 'Claude Code is missing. Install it, sign in and restart Lagotto.',
      });
    }

    // Started in the checkout, a program can load settings that the branch put there.
    const folder = yield* files.makeTempDirectoryScoped();

    yield* checkAccount(program, { path, folder });

    const args = [...flags, '--add-dir', root, '--json-schema', schema];
    const child = yield* start(program, args, { path, folder, input: question });

    const ended = yield* child.stdout.pipe(
      Stream.decodeText,
      Stream.splitLines,
      Stream.map((line) => readEnded(line)),
      Stream.filter(Option.isSome),
      Stream.runHead,
    );

    return yield* Option.match(Option.flatten(ended), {
      onNone: () => Effect.fail(new ReviewError({ message: noAnswer })),
      onSome: readEnd,
    });
  },
  Effect.scoped,
  Effect.catchTag('PlatformError', () => Effect.fail(new ReviewError({ message: noAnswer }))),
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
