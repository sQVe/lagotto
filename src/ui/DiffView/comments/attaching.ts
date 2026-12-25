import {
  attachmentLimit,
  attachmentMarkdown,
  tooLarge,
} from '../../../core/attachments/attachments.ts';
import type { MarkdownField } from './markdownField/markdownField.ts';

/** Gives a file to the host, which answers where its copy is. */
export type AttachFile = (
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
) => Promise<{ readonly path: string; readonly isPicture: boolean }>;

interface Target {
  readonly element: HTMLElement;
  readonly field: MarkdownField;
  readonly attach: AttachFile;
  /** Says what went wrong, or nothing any more. */
  readonly say: (problem: string) => void;
  /** All files are in the text. */
  readonly settled: () => void;
}

interface Taking {
  /** Lets the reader pick files. */
  readonly pick: () => void;
  /** Ends once no file is on its way, and is nothing when none is. */
  readonly attaching: () => Promise<void> | undefined;
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Lagotto cannot reach the review host.';

/** Some programs copy a picture of the text next to the text itself. */
const isText = ({ types }: DataTransfer) =>
  types.includes('text/plain') && types.includes('text/html');

const holdsFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;

let boxesWaiting = 0;

/** Whether any comment waits for a file, also one that is scrolled out of the page. */
export const isAttaching = (): boolean => boxesWaiting > 0;

/** Takes files that are pasted, dropped or picked. */
export const takeFiles = ({ element, field, attach, say, settled }: Target): Taking => {
  let copying: Promise<void> | undefined;
  /** What went wrong since files last began to come. */
  let problems: readonly string[] = [];

  const read = async (file: File) => {
    if (file.size > attachmentLimit) {
      throw new Error(tooLarge);
    }

    const content = await file.arrayBuffer().catch(() => {
      throw new Error('It is a folder, or Lagotto cannot read it.');
    });

    const bytes = new Uint8Array(content);

    return attachmentMarkdown(await attach(file.name, bytes));
  };

  const start = (list: FileList, pointer?: { x: number; y: number }) => {
    const files = Array.from(list);
    const place = field.keepPlace(pointer);

    const addOne = async (file: File) => {
      try {
        place.insert(await read(file));
      } catch (error) {
        problems = [...problems, 'Could not attach ' + file.name + '. ' + reasonOf(error)];
      }
    };

    const addAll = async (earlier: Promise<void> | undefined) => {
      await earlier;
      // One after another, so that they stand in the order they were given.
      await files.reduce((last, file) => last.then(() => addOne(file)), Promise.resolve());
      place.giveUp();

      if (copying === mine) {
        copying = undefined;
        boxesWaiting -= 1;
        element.toggleAttribute('data-attaching', false);
      }

      // An empty comment stays with its message, because the reader can have left it by then.
      if (problems.length > 0) {
        say(problems.join('\n'));
      } else {
        settled();
      }
    };

    if (!copying) {
      boxesWaiting += 1;
      problems = [];
      say('');
    }

    const mine = addAll(copying);

    copying = mine;
    element.toggleAttribute('data-attaching', true);
  };

  const paste = (event: ClipboardEvent) => {
    const { clipboardData } = event;

    if (clipboardData && clipboardData.files.length > 0 && !isText(clipboardData)) {
      event.preventDefault();
      start(clipboardData.files);
    }
  };

  // Before the field, which would paste the name of a file.
  element.addEventListener('paste', paste, { capture: true });

  element.addEventListener('dragover', (event) => {
    if (holdsFiles(event) && event.dataTransfer) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  });

  element.addEventListener('drop', (event) => {
    if (holdsFiles(event) && event.dataTransfer) {
      event.preventDefault();
      field.focus();
      start(event.dataTransfer.files, { x: event.clientX, y: event.clientY });
    }
  });

  const pick = () => {
    const input = document.createElement('input');

    input.type = 'file';
    input.multiple = true;

    input.addEventListener('change', () => {
      if (input.files) {
        field.focus();
        start(input.files);
      }
    });

    input.click();
  };

  return { pick, attaching: () => copying };
};
