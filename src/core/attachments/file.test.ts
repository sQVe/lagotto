import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { attachmentLimit } from './attachments.ts';
import { attachFile, readAttachment } from './file.ts';

const gif = new TextEncoder().encode('GIF89a \0 \0 and more');
const text = new TextEncoder().encode('one\ntwo');

it.effect('keeps one copy of a file under its own name, and leaves nothing else behind', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const data = yield* files.makeTempDirectoryScoped();
    const { path, isPicture } = yield* attachFile(data, 'a log.txt', text);
    const again = yield* attachFile(data, 'a log.txt', text);

    expect(path).toMatch(/\/attachments\/[0-9a-f]{32}\/a-log\.txt$/u);
    expect(isPicture).toBe(false);
    expect(again.path).toBe(path);
    expect(yield* files.readFileString(path)).toBe('one\ntwo');
    expect(yield* files.readDirectory(data + '/attachments')).toHaveLength(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('shows a picture only when both its name and its content are of one', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const data = yield* files.makeTempDirectoryScoped();
    const picture = yield* attachFile(data, 'shot.gif', gif);
    const unnamed = yield* attachFile(data, 'shot', gif);
    const fake = yield* attachFile(data, 'fake.gif', text);

    expect(picture.isPicture).toBe(true);
    expect(unnamed.isPicture).toBe(false);
    expect(fake.isPicture).toBe(false);
    expect(yield* readAttachment(data, picture.path)).toContain('data:image/gif;base64,');

    expect(yield* Effect.flip(readAttachment(data, fake.path))).toMatchObject({
      message: 'Picture unavailable.',
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reads no file outside its folder', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const data = yield* files.makeTempDirectoryScoped();
    const { path } = yield* attachFile(data, 'shot.gif', gif);
    const digest = path.split('/').at(-2) ?? '';
    const other = yield* files.makeTempDirectoryScoped();

    yield* files.makeDirectory(other + '/attachments/' + digest, { recursive: true });
    yield* files.writeFile(other + '/attachments/' + digest + '/shot.gif', gif);

    for (const outside of [
      other + '/attachments/' + digest + '/shot.gif',
      data + '/attachments/../..' + other + '/attachments/' + digest + '/shot.gif',
      data + '/attachments/' + digest,
    ]) {
      expect(yield* Effect.flip(readAttachment(data, outside))).toMatchObject({
        message: 'Picture unavailable.',
      });
    }
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('refuses a file that is too large, and keeps nothing of it', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const data = yield* files.makeTempDirectoryScoped();

    const refused = yield* Effect.flip(
      attachFile(data, 'large', new Uint8Array(attachmentLimit + 1)),
    );

    expect(refused).toMatchObject({ message: 'Files can be up to 50 MB.' });
    expect(yield* files.readDirectory(data)).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says where the copy cannot go and what to check', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const data = yield* files.makeTempDirectoryScoped();

    yield* files.writeFileString(data + '/attachments', 'in the way');

    expect(yield* Effect.flip(attachFile(data, 'build.log', text))).toMatchObject({
      message:
        'Lagotto could not save a copy in ' +
        data +
        '/attachments. Check that you may change the folder and that the disk has room.',
    });

    expect(yield* files.readFileString(data + '/attachments')).toBe('in the way');
  }).pipe(Effect.provide(NodeServices.layer)),
);
