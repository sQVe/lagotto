import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { Config, Effect, FileSystem, Option, Schema } from 'effect';

/** The part that Lagotto needs of the record that a running T3 server keeps. */
const Record = Schema.fromJsonString(Schema.Struct({ origin: Schema.String }));

const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

const originOf = (address: string) => (URL.canParse(address) ? new URL(address) : undefined);

/** The sign-in is sent there, so an address on another computer does not count. */
export const isLocal = (address: URL | undefined): address is URL =>
  address?.protocol === 'http:' && loopback.has(address.hostname);

/** The folder where T3 on this computer saves what it knows. */
export const userData = Effect.gen(function* () {
  const chosen = yield* Config.option(Config.String('T3CODE_HOME'));
  const folder = Option.getOrElse(chosen, () => '');

  const home = isAbsolute(folder) ? folder : join(yield* Effect.try(homedir), '.t3');

  return join(home, 'userdata');
});

/** Finds the address of the T3 server that runs on this computer, or nothing without one. */
export const findServer: Effect.Effect<string | undefined, never, FileSystem.FileSystem> =
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const path = join(yield* userData, 'server-runtime.json');
    const text = yield* files.readFileString(path);
    const { origin } = yield* Schema.decodeEffect(Record)(text);
    const local = originOf(origin);

    return isLocal(local) ? local.origin : undefined;
  }).pipe(Effect.orElseSucceed(() => undefined));
