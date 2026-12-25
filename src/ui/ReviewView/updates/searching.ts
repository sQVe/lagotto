import { Outside } from '../../hiding.ts';
import { hidesSome, narrow } from '../../narrowing.ts';
import { firstMatchFrom, isTextSearch, matchIn, openAtFirst } from '../../textSearch/textSearch.ts';
import {
  EnterSearch,
  FocusDiff,
  FocusList,
  FocusSearch,
  KeepFocus,
  ReadSelected,
} from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import { goToMatch, keepMatch, lineAt, showMatch } from '../matches.ts';
import { endSearch, openFile, refilter, settle } from '../moving.ts';
import { noFilter } from '../opening.ts';
import { choose, searchesFor } from '../sending.ts';

const toggle = <T>(all: readonly T[], one: T) =>
  all.includes(one) ? all.filter((other) => other !== one) : [...all, one];

/** Searches and filters the files. */
export const searchingUpdates = {
  TypedQuery: ReviewDefinition.update('TypedQuery', (context, { query }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settle(refilter(model, { query }));

    return context.set(next).run(...searchesFor(next));
  }),
  PickedMode: ReviewDefinition.update('PickedMode', (context, { mode }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settle(refilter(model, { mode }));

    return context.set(next).run(...searchesFor(next));
  }),
  RequestedSearch: ReviewDefinition.update('RequestedSearch', (context) =>
    context.set(context.model).run(ReadSelected.make({})),
  ),
  PressedSearch: ReviewDefinition.update(
    'PressedSearch',
    (context, { again, selected = '', outside = false }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      if (again) {
        const mode = model.mode === 'text' ? 'name' : 'text';
        const switched = settle(refilter(model, { mode }));

        return context.set(switched).run(...searchesFor(switched));
      }

      const isNew = selected !== '';
      const query = isNew ? selected : model.query;
      const starts = isNew || query === '';
      const started = starts ? refilter(model, { query, mode: 'text' }) : model;
      const next = settle(started);
      const entering = outside ? [EnterSearch.make({})] : [];
      const running = [...(isNew ? searchesFor(next) : []), ...entering];

      if (model.choices.sidebar) {
        return context.set(next).run(...running);
      }

      const { chosen, save } = choose(next, { sidebar: true });

      return context.set(chosen).run(...running, save);
    },
  ),
  FoundText: ReviewDefinition.update('FoundText', ({ model }, { query, found }) => {
    if (model.state !== 'ready' || query !== model.query || !isTextSearch(model)) {
      return model;
    }

    const next = narrow(model, { found: { ...found, query } });
    const kept = keepMatch(model, next);

    if (kept) {
      return settle({ ...next, ...kept, searchProblem: undefined });
    }

    const at = firstMatchFrom(found.lines, model.order, model.selected);
    const openMatches = openAtFirst(found.lines, model.closed);

    // Only going to a match opens its file.
    return showMatch({ ...next, openMatches, searchProblem: undefined }, at, model.closed);
  }),
  FailedSearch: ReviewDefinition.update('FailedSearch', ({ model }, { query, message }) =>
    model.state === 'ready' && query === model.query && isTextSearch(model)
      ? { ...settle(narrow(model, { found: undefined })), searchProblem: message }
      : model,
  ),
  ClosedSearchProblem: ReviewDefinition.update('ClosedSearchProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, searchProblem: undefined } : model,
  ),
  PressedEnter: ReviewDefinition.update('PressedEnter', ({ model }, { back }) => {
    if (model.state !== 'ready') {
      return model;
    }

    if (isTextSearch(model)) {
      // A match in a closed file is only seen once the reader goes to it.
      const file = lineAt(model)?.file;
      const isUnseen = file !== undefined && model.closed.includes(file);
      const forward = isUnseen ? 0 : 1;
      const step = back ? -1 : forward;

      // The answer to what is typed now goes to its first match itself.
      return model.found?.query === model.query ? goToMatch(model, model.at + step) : model;
    }

    const first = model.rows[0];

    return model.mode === 'name' && model.query.trim() !== '' && first !== undefined
      ? openFile(model, first)
      : model;
  }),
  ClickedMatch: ReviewDefinition.update('ClickedMatch', ({ model }, { row }) =>
    model.state === 'ready' && model.found
      ? goToMatch(model, matchIn(model.found.lines, row))
      : model,
  ),
  ToggledMatches: ReviewDefinition.update('ToggledMatches', ({ model }, { file }) =>
    model.state === 'ready' ? { ...model, openMatches: toggle(model.openMatches, file) } : model,
  ),
  ClearedSearch: ReviewDefinition.update('ClearedSearch', (context) =>
    context.model.state === 'ready'
      ? context.set(settle(endSearch(context.model))).run(FocusDiff.make({}))
      : context.model,
  ),
  PressedDown: ReviewDefinition.update('PressedDown', (context) =>
    context.set(context.model).run(FocusList.make({})),
  ),
  LeftList: ReviewDefinition.update('LeftList', (context) =>
    context.set(context.model).run(FocusSearch.make({})),
  ),
  MovedFocus: ReviewDefinition.update('MovedFocus', ({ model }) => model),
  PickedKind: ReviewDefinition.update('PickedKind', (context, { kind }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settle(refilter(model, { kinds: toggle(model.kinds, kind) }));

    return context.set(next).run(...searchesFor(next));
  }),
  TypedOnly: ReviewDefinition.update('TypedOnly', (context, { patterns }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settle(refilter(model, { only: patterns }));

    return context.set(next).run(...searchesFor(next));
  }),
  ClickedShowAll: ReviewDefinition.update('ClickedShowAll', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { chosen, save } = choose(model, { hide: '' });
    // What hides nothing here can hide files in another branch.
    const isHiding = hidesSome(model);
    const shown = isHiding ? chosen : model;
    const saves = isHiding ? [save] : [];
    // The reader wants to see the matches in the files that are hidden.
    const query = isTextSearch(model) && model.hidden.length > 0 ? model.query : '';
    // A hidden file that was picked shows only until the filter goes.
    const { hidden } = narrow(model, { pinned: undefined });
    const passed = hidden.length > 0 ? Outside.literals : model.passed;
    const next = settle(refilter(shown, { ...noFilter, query, passed }));

    return context.set(next).run(KeepFocus.make({}), ...searchesFor(next), ...saves);
  }),
};
