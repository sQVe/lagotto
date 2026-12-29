import type { NameAt } from '../../../core/review.ts';
import { actBeside, showBeside, showLine } from '../../beside/beside.ts';
import type { Beside } from '../../beside/beside.ts';
import { matchAt, matchIn } from '../../textSearch/textSearch.ts';
import { EnterBeside, EnterDrawn, FocusDiff, ReadMatchRow } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { FindName } from '../host.ts';
import { askDiff, moveDiff } from '../moving.ts';
import { answerWith, isAbout, nameInMatch, placesOf, wentTo } from '../names/answers.ts';
import type { FoundName, NameAnswer } from '../names/answers.ts';
import { searchesAfter } from '../sending.ts';
import { readShown } from './openingUnchanged.ts';

/** The answers that the area shows, or can go back to. */
const reachable = ({ place, back, last }: Beside, names: readonly NameAnswer[]) => {
  const kept = new Set(
    [place, ...back, ...last].map((step) => (step.kind === 'names' ? step.by : '')),
  );

  return names.filter(({ by }) => kept.has(by));
};

const replace = (model: Ready, next: NameAnswer): Ready => ({
  ...model,
  names: model.names.map((answer) => (answer.by === next.by ? next : answer)),
});

/** The answer that the area shows. */
export const shownName = ({
  beside: { open, place },
  names,
}: Pick<Ready, 'beside' | 'names'>): NameAnswer | undefined =>
  open && place.kind === 'names' ? names.find(({ by }) => by === place.by) : undefined;

/** Shows an answer that the area already has, or asks again when that failed. */
export const showAgain = (
  model: Ready,
  at: typeof NameAt.Type,
  { by, state }: NameAnswer,
): readonly [Ready, readonly ReturnType<typeof EnterBeside.make | typeof FindName.make>[]] => {
  const { version, beside } = model;
  const shown = { ...model, beside: showBeside(beside, { kind: 'names', by }) };

  return state === 'failed'
    ? [
        replace(shown, { by, at, state: 'asked' }),
        [FindName.make({ version, by, ...at }), EnterBeside.make({})],
      ]
    : [shown, [EnterBeside.make({})]];
};

const ask = (model: Ready, at: typeof NameAt.Type | undefined, wentOn = false) => {
  const { version, names, beside: before } = model;
  const { place, open } = before;
  const last = place.kind === 'names' ? names.find(({ by }) => by === place.by) : undefined;
  // Without a name, the key brings back the list that it closed.
  const reopens = !open && !wentOn && last?.at !== undefined;
  const isSame = at ? isAbout(last, at) : reopens;

  // Asking twice must not take two steps to go back from.
  if (last?.at && isSame) {
    return showAgain(model, last.at, last);
  }

  const by = 'name ' + before.sequence;

  const beside = showBeside(before, {
    kind: 'names',
    by,
    nameless: !at,
  });

  const answer = { by, at, state: at ? 'asked' : 'nothing' } as const;
  const next = { ...model, beside, names: [...reachable(beside, names), answer] };
  const finding = at ? [FindName.make({ version, by, ...at })] : [];

  return [next, [...finding, EnterBeside.make({})]] as const;
};

/** Goes to a row of an answer, in the diff or else in a file that did not change. */
export const goToNamed = (
  model: Ready,
  answer: FoundName,
  row: number,
  show: typeof showLine = showLine,
): { readonly next: Ready; readonly isInDiff: boolean } | undefined => {
  const place = placesOf(answer)[row];

  if (!place) {
    return undefined;
  }

  const chosen = { ...answer, row };
  const marked = replace(model, chosen);
  const inReview = wentTo(chosen);

  if (!inReview) {
    return { next: { ...marked, beside: show(marked.beside, place) }, isInDiff: false };
  }

  const { index, side, line } = inReview;
  const next = moveDiff(marked, index, { side, line, opens: true }, answer.by);

  return { next, isInDiff: true };
};

/** Finds where a name is defined and used, and lists that beside the diff. */
export const namingUpdates = {
  PressedName: ReviewDefinition.update('PressedName', ({ model }) =>
    model.state === 'ready' ? askDiff(model, 'name', model.selected) : model,
  ),
  PressedNameBeside: ReviewDefinition.update('PressedNameBeside', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { beside } = model;

    if (beside.place.kind === 'search') {
      return context.set(model).run(ReadMatchRow.make({}));
    }

    if (beside.place.kind === 'names') {
      return context.set({ ...model, beside: { ...beside, open: false } }).run(FocusDiff.make({}));
    }

    const hasCode = beside.place.kind === 'file' || beside.place.kind === 'unchanged';

    return hasCode ? { ...model, beside: actBeside(beside, 'name', 0) } : model;
  }),
  AskedMatch: ReviewDefinition.update('AskedMatch', (context, { row }) => {
    const { model } = context;

    if (model.state !== 'ready' || !model.found) {
      return model;
    }

    const { lines } = model.found;
    const isElsewhere = row !== undefined && row !== matchAt(lines, model.at)?.row;
    // The search comes back at its current match, and the next step goes there first.
    const moved = isElsewhere ? { ...model, at: matchIn(lines, row), atMatch: false } : model;
    const { row: at, nth } = matchAt(lines, moved.at) ?? { row: 0, nth: 0 };
    const [next, commands] = ask(moved, nameInMatch(model.review.files, lines[at], nth));

    return context.set(next).run(...commands);
  }),
  AskedName: ReviewDefinition.update('AskedName', (context, { at, wentOn }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const [next, commands] = ask(model, at, wentOn);

    return context.set(next).run(...commands);
  }),
  FoundName: ReviewDefinition.update('FoundName', (context, { version, by, found }) => {
    const { model } = context;
    const answer = model.state === 'ready' ? model.names.find((one) => one.by === by) : undefined;

    return model.state === 'ready' && model.version === version && answer
      ? context.set(replace(model, answerWith(answer, found))).run(EnterDrawn.make({}))
      : model;
  }),
  FailedName: ReviewDefinition.update('FailedName', ({ model }, { version, by, message }) => {
    const answer = model.state === 'ready' ? model.names.find((one) => one.by === by) : undefined;

    return model.state === 'ready' && model.version === version && answer
      ? replace(model, { by, at: answer.at, state: 'failed', problem: message })
      : model;
  }),
  ToggledUnknown: ReviewDefinition.update('ToggledUnknown', ({ model }) => {
    const answer = model.state === 'ready' ? shownName(model) : undefined;

    return model.state === 'ready' && answer?.state === 'found'
      ? replace(model, { ...answer, listsUnknown: !answer.listsUnknown })
      : model;
  }),
  ClickedNamedPlace: ReviewDefinition.update('ClickedNamedPlace', (context, { row }) => {
    const { model } = context;
    const answer = model.state === 'ready' ? shownName(model) : undefined;

    const went =
      model.state === 'ready' && answer?.state === 'found'
        ? goToNamed(model, answer, row)
        : undefined;

    if (model.state !== 'ready' || !went) {
      return model;
    }

    const { next, isInDiff } = went;

    return isInDiff
      ? context.set(next).run(...searchesAfter(model, next))
      : context.set(next).run(...readShown(next), EnterBeside.make({}));
  }),
};
