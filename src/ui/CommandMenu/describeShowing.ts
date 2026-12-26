import { icons } from '../../kit/icons/icons.ts';
import type { FileView, Shown } from '../DiffView/DiffView.ts';
import { viewActions, wholeActions } from '../DiffView/gaps/gaps.ts';
import { CommandMenuMessage } from './messages.ts';
import { synonyms } from './synonyms.ts';

interface Row {
  readonly label: string;
  readonly synonyms: string;
  readonly icon: string;
  readonly message: typeof CommandMenuMessage.Type;
}

/** What shows the current file in another way. */
export const describeShowing = ({
  shown,
  view,
}: {
  readonly shown: typeof Shown.Type;
  readonly view: typeof FileView.Type;
}): readonly Row[] => {
  const whole = shown && {
    label: wholeActions[shown],
    synonyms: synonyms.whole,
    icon: shown === 'whole' ? icons.fold : icons.unfold,
    message: CommandMenuMessage.PickedWhole(),
  };

  const other = view && {
    label: viewActions[view],
    synonyms: synonyms.view,
    icon: view === 'rendered' ? icons.code : icons.rendered,
    message: CommandMenuMessage.PickedView(),
  };

  return [whole, other].filter((row) => row !== null);
};
