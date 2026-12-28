import { stopList } from '../layout/stopList.ts';
import type { StopList } from '../layout/stopList.ts';
import type { CurrentStop } from './currentStop.ts';
import { keepNumbers } from './keepNumbers.ts';
import { partMarks } from './partMarks.ts';
import type { PartMarks } from './partMarks.ts';

type Drawn = Omit<Parameters<typeof partMarks>[0], 'regroup' | 'stops'>;
type Listed = Pick<Parameters<typeof stopList>[0], 'startOf'>;

interface Context extends Drawn, Listed {
  readonly spot: Parameters<typeof keepNumbers>[0]['spot'];
  readonly reading: () => Pick<CurrentStop, 'depthOnScreen'>;
  /** What draws the changes, which can start at other rows after they part or join. */
  readonly changes: () => { readonly renew: () => void };
}

interface PartedStops {
  readonly stops: StopList;
  readonly marks: PartMarks;
}

/** The changes of a review and the marks that part them, which each need the other. */
export const partedStops = ({ spot, reading, changes, ...review }: Context): PartedStops => {
  const stops = stopList({
    ...review,
    parts: () => marks.parts(),
    rowsOn: (file, page) => marks.rowsOn(file, page),
  });

  const regroup = (change: () => void) => {
    const renumber = keepNumbers({
      spot,
      stops,
      depthOnScreen: (stop) => reading().depthOnScreen(stop),
    });

    change();
    stops.renew();
    changes().renew();
    renumber();
  };

  const marks: PartMarks = partMarks({ ...review, stops, regroup });

  return {
    stops,
    marks: {
      ...marks,
      set(...viewed): void {
        regroup(() => {
          marks.set(...viewed);
        });
      },
    },
  };
};
