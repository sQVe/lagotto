import { isSearchable } from '../../../../core/textPattern.ts';
import {
  bringBack,
  chooseComment,
  chosenComment,
  commentFrom,
  hasLeft,
  lastList,
  listComments,
  stepToLine,
} from '../../../beside/beside.ts';
import type { Beside } from '../../../beside/beside.ts';
import { commands, keysOf } from '../../../commands.ts';
import { EnterBeside, FocusDiff, ShowRow } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import { goToMatch } from '../../matches.ts';
import { groupsOf } from '../../names/answers.ts';
import { searchesAfter, tell } from '../../sending.ts';
import { openAtFile, showComment } from '../besiding/besiding.ts';
import { goToNamed } from '../naming.ts';
import { readShown } from '../openingUnchanged.ts';

type List = Beside['place'];

type Step = 1 | -1;

/** Where a step leads: to the diff, or to a file beside it. Or why there is no step. */
type Went = { readonly next: Ready; readonly isInDiff: boolean } | 'none' | 'waits' | 'end';

const inDiff = (next: Ready): Went => ({ next, isInDiff: true });

/** Goes round and round, as Enter in the search does. */
const stepInSearch = (model: Ready, step: Step): Went => {
  const { text, found, searchProblem, at, atMatch } = model;

  if (!isSearchable(text) || searchProblem !== undefined) {
    return 'none';
  }

  if (found?.query !== text || found.outdated === true) {
    return 'waits';
  }

  if (found.lines.length === 0) {
    return 'none';
  }

  // The first step goes to the marked match itself.
  const forward = atMatch ? 1 : 0;
  const change = step > 0 ? forward : -1;

  return inDiff(goToMatch(model, at + change));
};

const stepInNames = (model: Ready, by: string, step: Step): Went => {
  const answer = model.names.find((one) => one.by === by);

  if (answer?.state !== 'found') {
    return answer?.state === 'asked' ? 'waits' : 'none';
  }

  const total = groupsOf(answer).visible;

  if (total === 0) {
    return 'none';
  }

  const start = step > 0 ? -1 : total;
  // The marked row can be one of the possible uses that no longer show.
  const row = Math.min(answer.row ?? start, total) + step;

  return row < 0 || row >= total ? 'end' : (goToNamed(model, answer, row, stepToLine) ?? 'end');
};

/** The comments that the diff can go to. One on the whole review has no place there. */
const placedComments = ({ comments, order, review }: Ready) =>
  listComments(comments, order).filter(
    (comment) => comment.kind !== 'review' && review.files[comment.index] !== undefined,
  );

/** What moves the diff through the comments, so that one step back undoes it all. */
const by = 'comments';

const stepInComments = (model: Ready, chosen: string | undefined, step: Step): Went => {
  const placed = placedComments(model);

  if (placed.length === 0) {
    return 'none';
  }

  const at = placed.findIndex(({ id }) => id === chosen);
  const isThere = [by, chosen].some((one) => one !== undefined && hasLeft(model.beside, one));
  // The first step goes to the marked comment itself, as in a search.
  const next = isThere ? at + step : at;
  const comment = at === -1 ? commentFrom(placed, model.order, model.selected) : placed[next];

  if (!comment) {
    return 'end';
  }

  const beside = chooseComment(model.beside, comment.id);

  return inDiff(showComment({ ...model, beside }, by));
};

/** The comment that the reader chose, without the first one that stands in until then. */
const chosenIn = (model: Ready, list: List) => {
  const listed = listComments(model.comments, model.order);
  const isChosen = list.kind === 'comments' && list.at !== undefined;

  return isChosen ? chosenComment({ place: list }, listed)?.id : undefined;
};

/** Goes to a place in the list, which shows again first. */
const stepIn = (model: Ready, list: List, step: Step): Went => {
  const shown = { ...model, beside: bringBack(model.beside, list) };

  if (list.kind === 'search') {
    return stepInSearch(shown, step);
  }

  return list.kind === 'names'
    ? stepInNames(shown, list.by, step)
    : stepInComments(shown, chosenIn(model, list), step);
};

const describeNone = ({ choices }: Ready) => {
  const search = keysOf(commands.search).join('+');
  const keys = choices.letters ? [...keysOf(commands.names), search] : [search];

  return 'No list to go through. Press ' + keys.join(' or ') + ' first.';
};

const stepPlace = (model: Ready, back: boolean) => {
  const { beside } = model;
  const list = lastList(beside);
  const step = back ? -1 : 1;
  const went = list ? stepIn(model, list, step) : 'none';

  if (!list || went === 'none') {
    return { model: tell(model, describeNone(model)), run: [] };
  }

  // The reader sees where they are in the list before the next step.
  if (!beside.open) {
    const shown = openAtFile({ ...model, beside: bringBack(beside, list) });

    return { model: shown, run: [ShowRow.make({})] };
  }

  if (went === 'waits') {
    return { model, run: [] };
  }

  if (went === 'end') {
    const end = back ? 'Start of the list.' : 'End of the list.';

    return { model: tell(model, end), run: [] };
  }

  const { next, isInDiff } = went;

  return isInDiff
    ? {
        model: { ...next, placed: next.sequence },
        run: [FocusDiff.make({}), ShowRow.make({}), ...searchesAfter(model, next)],
      }
    : { model: next, run: [...readShown(next), EnterBeside.make({})] };
};

/** Goes through the list beside the diff while the reader stays in the code. */
export const listSteppingUpdates = {
  PressedPlace: ReviewDefinition.update('PressedPlace', (context, { back }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, run } = stepPlace(context.model, back);

    return context.set(model).run(...run);
  }),
  HeldPlaceKey: ReviewDefinition.update('HeldPlaceKey', (context, { back }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { told } = context.model;
    const { model, run } = stepPlace(context.model, back);
    const isSaid = told !== undefined && model.told?.trimEnd() === told.trimEnd();

    // Saying the end of a list again and again would make the notice flicker.
    return isSaid && run.length === 0 ? context.model : context.set(model).run(...run);
  }),
};
