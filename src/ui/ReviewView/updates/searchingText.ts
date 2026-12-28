import { Subscription } from 'effect/ui';

import { showBeside, startAfresh } from '../../beside/beside.ts';
import { searchedIn } from '../../narrowing.ts';
import { firstMatchFrom, matchIn, openAtFirst } from '../../textSearch/textSearch.ts';
import {
  diffEnters,
  EnterDrawn,
  EnterMatches,
  EnterSearch,
  FocusDiff,
  FocusTextField,
  GoOnFromSearch,
  ReadSelected,
  ShowRow,
} from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Message, Ready } from '../definition.ts';
import { goToMatch, keepMatch, showsSearch } from '../matches.ts';
import { searchesAfter, searchesFor } from '../sending.ts';
import { toggle } from '../toggle.ts';

/** Searches for other text. What was found stays until the answer, unless there will be none. */
const searchFor = (model: Ready, text: string) => {
  const next = { ...model, text };
  const searches = searchesFor(next);

  return {
    next: searches.length === 0 ? { ...next, found: undefined, searchProblem: undefined } : next,
    searches,
  };
};

/** Hears Enter on the diff while the search shows. */
export const enteringOf = (
  model: Pick<Ready, 'beside'>,
): readonly Subscription.Subscription<Message>[] =>
  showsSearch(model) ? [Subscription.make('entering', true, () => diffEnters)] : [];

/** Searches the text of the changes beside the diff, which moves only to a match that is asked for. */
export const searchingTextUpdates = {
  RequestedSearch: ReviewDefinition.update('RequestedSearch', (context, { closes }) =>
    context.set(context.model).run(ReadSelected.make({ closes })),
  ),
  PressedSearch: ReviewDefinition.update('PressedSearch', (context, { again, selected }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { beside } = model;

    if (again) {
      return context.set({ ...model, beside: { ...beside, open: false } }).run(FocusDiff.make({}));
    }

    const isSame = selected === '' || selected === model.text;
    const before = isSame ? beside : startAfresh(beside);

    const shown = {
      ...model,
      beside: showBeside(before, { kind: 'search' }),
      waits: undefined,
    };

    if (isSame) {
      return context.set(shown).run(EnterSearch.make({}));
    }

    const { next, searches } = searchFor(shown, selected);

    return context.set(next).run(...searches, EnterSearch.make({}));
  }),
  TypedText: ReviewDefinition.update('TypedText', (context, { text }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { next, searches } = searchFor(context.model, text);

    return context.set({ ...next, waits: undefined }).run(...searches);
  }),
  FoundText: ReviewDefinition.update('FoundText', (context, { query, found }) => {
    const { model } = context;

    if (model.state !== 'ready' || query !== model.text) {
      return model;
    }

    const answer = { found: { ...found, query }, searchProblem: undefined, waits: undefined };
    const next = { ...model, ...answer };
    const kept = keepMatch(model, next);
    const files = new Set(searchedIn(model).files);
    const before = model.found?.query === query ? model.found.lines : [];
    // A file that the filter took out of the list takes the focus of its row with it.
    const focus = before.some(({ file }) => !files.has(file)) ? [EnterDrawn.make({})] : [];

    const { waits } = model;
    const isWaiting = waits?.sequence === model.sequence;

    const goesOn = isWaiting
      ? [GoOnFromSearch.make({ back: waits.back, found: found.lines.length > 0 })]
      : [];

    if (kept) {
      return context.set({ ...next, ...kept }).run(...focus, ...goesOn);
    }

    const at = firstMatchFrom(found.lines, model.order, model.selected);
    const openMatches = openAtFirst(found.lines, model.closed);

    return context.set({ ...next, at, atMatch: false, openMatches }).run(...focus, ...goesOn);
  }),
  FailedSearch: ReviewDefinition.update('FailedSearch', ({ model }, { query, message }) =>
    model.state === 'ready' && query === model.text
      ? { ...model, found: undefined, searchProblem: message, waits: undefined }
      : model,
  ),
  ClosedSearchProblem: ReviewDefinition.update('ClosedSearchProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, searchProblem: undefined } : model,
  ),
  SteppedMatch: ReviewDefinition.update('SteppedMatch', (context, { back }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { sequence } = model;

    // The matches of what was typed before are still there until the answer.
    if (model.found?.query !== model.text) {
      if (model.waits?.sequence === sequence) {
        return model;
      }

      // An earlier search can have failed, so ask again.
      const asked = searchesFor(model);

      return asked.length === 0
        ? model
        : context.set({ ...model, waits: { back, sequence } }).run(FocusDiff.make({}), ...asked);
    }

    const forward = model.atMatch ? 1 : 0;
    const step = back ? -1 : forward;
    const next = goToMatch(model, model.at + step);

    // Without a match to go to, the reader stays in the field to type something else.
    if (next === model) {
      return model;
    }

    return context
      .set({ ...next, placed: next.sequence })
      .run(FocusDiff.make({}), ShowRow.make({}), ...searchesAfter(model, next));
  }),
  ClickedMatch: ReviewDefinition.update('ClickedMatch', (context, { row }) => {
    const { model } = context;

    if (model.state !== 'ready' || !model.found) {
      return model;
    }

    const next = goToMatch(model, matchIn(model.found.lines, row));

    return context.set(next).run(...searchesAfter(model, next));
  }),
  ToggledMatches: ReviewDefinition.update('ToggledMatches', ({ model }, { file }) =>
    model.state === 'ready' ? { ...model, openMatches: toggle(model.openMatches, file) } : model,
  ),
  EnteredMatches: ReviewDefinition.update('EnteredMatches', (context) =>
    context.set(context.model).run(EnterMatches.make({})),
  ),
  LeftMatches: ReviewDefinition.update('LeftMatches', (context) =>
    context.set(context.model).run(FocusTextField.make({})),
  ),
};
