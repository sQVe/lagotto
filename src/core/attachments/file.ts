import { hash } from 'node:crypto';

import { Effect, FileSystem } from 'effect';

import { isPicturePath } from '../picturePath.ts';
import { pictureAddress } from '../pictures.ts';
import { ReviewError } from '../review.ts';
import {
  attachmentLimit,
  attachmentName,
  attachmentsFolder,
  safeName,
  tooLarge,
} from './attachments.ts';

const digestLength = 32;

/** Larger pictures take long to send and to draw, so the page shows only their name. */
const pictureLimit = 16_777_216;

const pictureIn = (bytes: Uint8Array) =>
  bytes.length > pictureLimit ? undefined : pictureAddress(bytes);

/**
 * Keeps a copy of a file, because the reader can move or delete their own, and one that was pasted
 * has none. The same file twice is one copy.
 */
export const attachFile = Effect.fn('attachFile')(
  function* (dataFolder: string, name: string, bytes: Uint8Array) {
    const files = yield* FileSystem.FileSystem;

    if (bytes.length > attachmentLimit) {
      return yield* new ReviewError({ message: tooLarge });
    }

    const digest = hash('sha256', bytes, 'hex').slice(0, digestLength);
    const folder = dataFolder + '/' + attachmentsFolder;
    const path = folder + '/' + digest + '/' + safeName(name);
    const isPicture = isPicturePath(path) && pictureIn(bytes) !== undefined;

    if (!(yield* files.exists(path))) {
      yield* files.makeDirectory(folder + '/' + digest, { recursive: true });

      const waiting = yield* files.makeTempDirectoryScoped({
        directory: folder,
        prefix: 'saving-',
      });

      // A copy that stops halfway must not pass for the whole file.
      yield* files.writeFile(waiting + '/file', bytes);
      yield* files.rename(waiting + '/file', path);
    }

    return { path, isPicture };
  },
  Effect.scoped,
  (attached, dataFolder) =>
    Effect.catchTag(attached, 'PlatformError', () =>
      Effect.fail(
        new ReviewError({
          message:
            'Lagotto could not save a copy in ' +
            dataFolder +
            '/' +
            attachmentsFolder +
            '. Check that you may change the folder and that the disk has room.',
        }),
      ),
    ),
);

/** An attached picture as an address for the page. Refuses any other file on the computer. */
export const readAttachment = Effect.fn('readAttachment')(function* (
  dataFolder: string,
  path: string,
) {
  const files = yield* FileSystem.FileSystem;
  const isOwn = path.startsWith(dataFolder + '/' + attachmentsFolder + '/');
  const unavailable = new ReviewError({ message: 'Picture unavailable.' });

  if (!isOwn || attachmentName(path) === undefined || path.split('/').includes('..')) {
    return yield* unavailable;
  }

  const bytes = yield* Effect.mapError(files.readFile(path), () => unavailable);

  return pictureIn(bytes) ?? (yield* unavailable);
});
