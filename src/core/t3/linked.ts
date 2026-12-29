import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { Effect, Schema } from 'effect';

import { ReviewError } from '../review.ts';
import type { Computer } from './link.ts';
import { userData } from './server.ts';

const Rows = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    addresses: Schema.fromJsonString(Schema.Array(Schema.String)),
  }),
);

/** How long to wait while T3 writes, in milliseconds. */
const longestWait = 1000;

const query =
  'SELECT environment_id AS id, label AS name, urls_json AS addresses FROM peer_environment_links ORDER BY label';

const cannotRead = new ReviewError({
  message:
    'Lagotto could not find the other computers in T3. Try again, or paste a whole https link.',
});

const readRows = (path: string) =>
  Effect.try(() => {
    const database = new DatabaseSync(path, { readOnly: true, timeout: longestWait });

    try {
      return database.prepare(query).all();
    } finally {
      database.close();
    }
  });

/**
 * Finds the computers that T3 on this computer is linked to, at each of their addresses. T3 tells a
 * sign-in that can only read just their names, so this looks in what T3 saves.
 */
export const findLinked: Effect.Effect<readonly (typeof Computer.Type)[], ReviewError> = Effect.gen(
  function* () {
    const folder = yield* userData;
    const rows = yield* readRows(join(folder, 'statev2.sqlite'));
    const linked = yield* Schema.decodeUnknownEffect(Rows)(rows);

    return linked.flatMap(({ id, name, addresses }) =>
      addresses.flatMap((address) => {
        const url = URL.parse(address);

        return url === null ? [] : [{ id, name, origin: url.origin }];
      }),
    );
  },
).pipe(Effect.mapError(() => cannotRead));
