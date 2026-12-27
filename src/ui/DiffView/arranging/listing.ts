import type { KeptLost, KeptPlace } from '../kept/kept.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { LostPlace, ReadingSpot, TopPlace } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { Folding } from './folding.ts';

interface Context {
  readonly root: HTMLElement;
  readonly node: HTMLElement;
  /** Whether the review has files, also when none of them is listed. */
  readonly hasFiles: boolean;
  /** The files in the diff, from the top down. */
  readonly order: { listed: readonly number[] };
  readonly laid: Pick<LaidOut, 'plan' | 'startOf'>;
  readonly spot: ReadingSpot;
  readonly scroller: Pick<Scroller, 'scrollPosition' | 'seek'>;
  /** Where to scroll for a file, or for what was chosen in it. */
  readonly topFor: (index: number) => number;
  readonly open: Folding['open'];
  readonly showFiles: () => void;
  readonly draw: () => void;
}

interface Leaving {
  /** The files that a filter left out, while each shows alone. */
  readonly leftFor: readonly number[];
  /** What was at the top before. */
  readonly before: KeptPlace | undefined;
}

/** Shows other files, or the same ones in another order. */
export interface Listing {
  /** Shows the files that are listed when the diff starts. */
  readonly start: () => void;
  readonly arrange: (next: readonly number[], leaving: Leaving) => void;
  /** Keeps the places of only these files that a filter left out. */
  readonly forgetLeft: (leftFor: readonly number[]) => void;
  /** What is at the top of the screen, or was there before it was left out. */
  readonly placeAtTop: () => TopPlace;
  /** What to go back to, for a newer version of the review. */
  readonly leftOut: () => KeptLost | undefined;
  /** Where to go back to in each file that shows alone. */
  readonly leftAlone: () => readonly KeptLost[];
  /** Remembers where the reader is. Tells later whether they are still there. */
  readonly holdPlace: () => () => boolean;
}

const ownFile = ({ anchor, kept }: LostPlace) => anchor?.index ?? kept?.index;

export const listing = ({
  root,
  node,
  hasFiles,
  order,
  laid,
  spot,
  scroller: { scrollPosition, seek },
  topFor,
  open,
  showFiles,
  draw,
}: Context): Listing => {
  /** How far the diff scrolled because other files came and went, and not the reader. */
  let rearranged = 0;

  const showListed = (wasListed: readonly number[]) => {
    const { listed } = order;
    const only = listed.length === 1 ? listed[0] : undefined;
    const wasAlone = wasListed.length === 1 && wasListed[0] === only;

    // The page would be empty below the header of a closed file.
    if (only !== undefined && !wasAlone) {
      open(only);
    }

    root.inert = hasFiles && listed.length === 0;
    showFiles();
  };

  const isStartSeen = (index: number) => {
    const depth = laid.startOf(index) - scrollPosition();

    return depth >= 0 && depth < node.clientHeight;
  };

  const pickedInView = () =>
    spot.chosen && isStartSeen(spot.chosen.index) ? spot.chosen.index : undefined;

  /** The files above a picked one can go elsewhere, and take what is on screen with them. */
  const keepSeen = (seen: number | undefined) => {
    if (seen !== undefined && spot.chosen?.index === seen && !isStartSeen(seen)) {
      seek(topFor(seen));
      spot.lost = undefined;
    }
  };

  const stillLost = () => (spot.lost?.scroll === node.scrollTop ? spot.lost : undefined);

  /** Where the reader was in a file that comes back in place of the one that a filter showed. */
  const placeAlone = ([index, ...others]: readonly number[]) =>
    index === undefined || others.length > 0 ? undefined : spot.alone.get(index);

  /** Scrolling in the file that a filter shows alone must not cost the place in the other one. */
  const keepAlone = (place: LostPlace, { leftFor, before }: Leaving) => {
    const own = ownFile(place);

    if (own !== undefined && leftFor.includes(own) && !spot.alone.has(own)) {
      const kept = place.kept ?? (before?.index === own ? before : undefined);

      spot.alone.set(own, { ...place, kept });
    }
  };

  const placeOnScreen = (): TopPlace => {
    const anchor = spot.anchorAtTop();

    return { anchor, delta: scrollPosition() - (anchor?.top ?? 0), order: order.listed };
  };

  const placeAtTop = (): TopPlace => {
    const place = stillLost()?.place;

    return place?.anchor ? place : placeOnScreen();
  };

  /** The place to go back to when these files are listed, or else to stay at. */
  const placeBefore = (next: readonly number[]): LostPlace =>
    placeAlone(next) ?? stillLost()?.place ?? placeAtTop();

  /** Whether too little is left below a place to show it at the top. */
  const isCutShort = ({ anchor, delta }: TopPlace) => {
    const atEnd = node.scrollTop >= node.scrollHeight - node.clientHeight - 1;
    const block = anchor && laid.plan.blocks.find((other) => blockKey(other) === blockKey(anchor));

    return atEnd && block !== undefined && block.top + delta - scrollPosition() >= 1;
  };

  /** The file to show in a place whose own file is left out: the next one, or else the last. */
  const nextListed = (place: LostPlace) => {
    const { listed } = order;
    const own = ownFile(place);

    if (own === undefined) {
      return listed[0] ?? -1;
    }

    const shown = new Set(listed);

    return (
      place.order.slice(place.order.indexOf(own)).find((index) => shown.has(index)) ??
      listed.at(-1) ??
      -1
    );
  };

  const isListed = (index: number | undefined): index is number =>
    index !== undefined && laid.plan.starts.has(index);

  /** Whether the reader picked another file than the one they had picked before a filter. */
  const hasPickedOther = (before: number | undefined) =>
    spot.chosen !== undefined && spot.chosen.index !== before;

  /** Goes back to a place, or else to a file near it, and remembers what is still left out. */
  const goBackTo = (place: LostPlace, picked: number | undefined, otherwise: number) => {
    spot.lost = undefined;

    const isHeld = spot.holdPosition(place.anchor, place.delta);

    if (!isHeld) {
      seek(otherwise);
    }

    const own = ownFile(place);
    const isNear = !isHeld && isListed(own);

    if (isNear && hasPickedOther(picked)) {
      return;
    }

    const isHere = isHeld && !isCutShort(place);
    const isAway = own !== undefined && !isHere;
    const isPickAway = picked !== undefined && !isListed(picked);

    if (isAway || isPickAway) {
      const { scrollTop: scroll } = node;

      spot.lost = { place: isAway ? { ...place } : undefined, picked, isNear, scroll };
    }
  };

  /** Makes a file the current one again that the reader had picked. */
  const pickAgain = (index: number | undefined) => {
    // Before its text is found, the place is not on screen.
    const canPick = !spot.chosen && spot.lost?.isNear !== true;

    if (canPick && isListed(index) && isStartSeen(index)) {
      const { scrollTop: scroll, clientHeight: viewport } = node;

      spot.chosen = { index, settling: false, scroll, viewport };
    }
  };

  return {
    start(): void {
      showListed([]);
    },
    arrange(next, leaving): void {
      spot.checkChosen();

      const lost = stillLost();
      const place = placeBefore(next);
      const onScreen = placeOnScreen();
      const wasPicked = lost ? lost.picked : spot.chosen?.index;
      const scroll = node.scrollTop;

      // A picked file that never reached the top must not pull the reader away from the one there.
      if (spot.chosen && Math.abs(scrollPosition() - topFor(spot.chosen.index)) >= 1) {
        spot.stopSettling();
      }

      const seen = pickedInView();
      const wasListed = order.listed;

      order.listed = next;
      keepAlone(place, leaving);
      // Until the reader scrolls, the place is that of a file that an earlier filter left out.
      keepAlone(onScreen, leaving);
      showListed(wasListed);

      if (spot.chosen && !laid.plan.starts.has(spot.chosen.index)) {
        spot.chosen = undefined;
      }

      const picked = topFor(spot.chosen?.index ?? nextListed(place));

      goBackTo(place, wasPicked, picked);
      keepSeen(seen);

      if (picked > scrollPosition() + node.clientHeight) {
        spot.chosen = undefined;
      }

      pickAgain(wasPicked);
      rearranged += node.scrollTop - scroll;
      draw();
    },
    forgetLeft(leftFor): void {
      for (const index of spot.alone.keys()) {
        if (!leftFor.includes(index)) {
          spot.alone.delete(index);
        }
      }
    },
    placeAtTop,
    leftOut(): KeptLost | undefined {
      const lost = stillLost();

      if (!lost || hasPickedOther(lost.picked)) {
        return undefined;
      }

      const { place, picked } = lost;

      return { place: place?.kept, picked, order: place?.order ?? [] };
    },
    leftAlone(): readonly KeptLost[] {
      return Array.from(spot.alone.values(), ({ kept: place, order: inOrder }) => ({
        place,
        picked: undefined,
        order: inOrder,
      }));
    },
    holdPlace(): () => boolean {
      spot.checkChosen();
      const from = spot.chosen;
      const scroll = node.scrollTop - rearranged;

      return () => {
        spot.checkChosen();

        return from ? spot.chosen === from : !spot.chosen && node.scrollTop - rearranged === scroll;
      };
    },
  };
};
