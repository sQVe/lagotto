import { Outside } from '../../../core/hiddenFiles.ts';
import { hidesSome, isSearching, narrow } from '../../narrowing.ts';
import { EnterFilter, FocusDiff, FocusList, FocusSearch, KeepFocus } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import { endSearch, openFile, refilter, settleFilter } from '../moving.ts';
import { noFilter } from '../opening.ts';
import { choose, searchesAfter, searchesFor } from '../sending.ts';
import { toggle } from '../toggle.ts';

/** Searches the files by name, and filters them. */
export const searchingUpdates = {
  TypedQuery: ReviewDefinition.update('TypedQuery', (context, { query }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const found = isSearching({ query }) ? refilter(model, { query }) : endSearch(model, query);
    const next = settleFilter(found);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  RequestedFilter: ReviewDefinition.update('RequestedFilter', (context) => {
    const { model } = context;

    if (model.state !== 'ready' || model.choices.sidebar) {
      return context.set(model).run(EnterFilter.make({}));
    }

    const { chosen, save } = choose(model, { sidebar: true });

    return context.set(chosen).run(save, EnterFilter.make({}));
  }),
  PressedEnter: ReviewDefinition.update('PressedEnter', (context) => {
    const { model } = context;
    const first = model.state === 'ready' ? model.rows[0] : undefined;

    if (model.state !== 'ready' || !isSearching(model) || first === undefined) {
      return model;
    }

    const next = openFile(model, first);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  ClearedSearch: ReviewDefinition.update('ClearedSearch', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settleFilter(endSearch(model));

    return context.set(next).run(FocusDiff.make({}), ...searchesAfter(model, next));
  }),
  PressedDown: ReviewDefinition.update('PressedDown', (context) =>
    context.set(context.model).run(FocusList.make({})),
  ),
  LeftList: ReviewDefinition.update('LeftList', (context) =>
    context.set(context.model).run(FocusSearch.make({})),
  ),
  PassedList: ReviewDefinition.update('PassedList', (context) =>
    context.set(context.model).run(FocusDiff.make({})),
  ),
  MovedFocus: ReviewDefinition.update('MovedFocus', ({ model }) => model),
  PickedKind: ReviewDefinition.update('PickedKind', (context, { kind }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settleFilter(refilter(model, { kinds: toggle(model.kinds, kind) }));

    return context.set(next).run(...searchesFor(next));
  }),
  TypedOnly: ReviewDefinition.update('TypedOnly', (context, { patterns }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = settleFilter(refilter(model, { only: patterns }));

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
    // A hidden file that was picked shows only until the filter goes.
    const { hidden } = narrow(model, { pinned: undefined });
    const passed = hidden.length > 0 ? Outside.literals : model.passed;
    const next = settleFilter(refilter(endSearch(shown), { ...noFilter, passed }));

    return context.set(next).run(KeepFocus.make({}), ...searchesFor(next), ...saves);
  }),
};
