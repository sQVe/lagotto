import { Effect, Equal, Option, Schedule, Stream, Struct } from 'effect';
import { Subscription } from 'effect/ui';

import type { Connections } from '../../../reload/connections.ts';
import { RefocusSetting } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { Ready, ReviewMessage } from '../../definition.ts';
import { withWork } from '../switching/switching.ts';
import { ConnectT3, DisconnectT3, findT3 } from './hostT3.ts';

const change = (model: Ready, changes: Partial<Ready['t3']>): Ready => ({
  ...model,
  t3: { ...model.t3, ...changes },
});

/** The repositories to ask T3 about. */
const repositoriesOf = ({ repositories, review }: Ready): readonly string[] =>
  Array.from(new Set([review.repository, ...repositories.map(({ folder }) => folder)]));

/** Asks what T3 does, for as long as somebody can see it. */
export const followingT3 = (
  model: Ready,
): readonly Subscription.Subscription<typeof ReviewMessage.Type, Connections>[] => {
  const repositories = repositoriesOf(model);

  const follows = Subscription.make('t3', [model.t3.answers, ...repositories].join('\n'), () =>
    Stream.fromEffectSchedule(
      Effect.option(findT3(repositories)),
      Schedule.spaced('1 second'),
    ).pipe(
      // One answer that is lost says nothing about T3, so the last one stays.
      Stream.flatMap((found) =>
        Option.isSome(found) ? Stream.succeed(found.value) : Stream.empty,
      ),
    ),
  );

  return model.visible ? [follows] : [];
};

/** Connects Lagotto to T3 in Settings. */
export const connectingT3Updates = {
  FoundT3: ReviewDefinition.update('FoundT3', ({ model }, found) => {
    if (model.state !== 'ready') {
      return model;
    }

    const { t3 } = model;
    const { state, problem: fileProblem, computers = [], work, newProjects = [] } = found;
    const read = { state, fileProblem, computers };
    const isSame = Equal.equals(Struct.pick(t3, ['state', 'fileProblem', 'computers']), read);

    // The answer comes every second, and is most often the same.
    const isSameWork =
      Equal.equals(model.work, work) && Equal.equals(model.newProjects, newProjects);

    return isSame && isSameWork ? model : withWork({ ...change(model, read), newProjects }, work);
  }),
  TypedT3Code: ReviewDefinition.update('TypedT3Code', ({ model }, { code }) =>
    model.state === 'ready' ? change(model, { code }) : model,
  ),
  PressedConnectT3: ReviewDefinition.update('PressedConnectT3', (context) => {
    const { model } = context;

    return model.state === 'ready' && !model.t3.isConnecting
      ? context
          .set(change(model, { isConnecting: true, problem: undefined }))
          .run(ConnectT3.make({ code: model.t3.code }))
      : model;
  }),
  AnsweredT3: ReviewDefinition.update('AnsweredT3', (context, { problem, state }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const answered = { isConnecting: false, problem, ...(state && { state, code: '' }) };

    // What the reader pressed or typed in is gone, or could not hold the focus meanwhile. T3 is
    // asked again at once, and says what still holds.
    return context
      .set({
        ...change(model, { ...answered, answers: model.t3.answers + 1 }),
        work: [],
        newProjects: [],
      })
      .run(RefocusSetting.make({ setting: 't3' }));
  }),
  PressedDisconnectT3: ReviewDefinition.update('PressedDisconnectT3', (context) => {
    const { model } = context;

    return model.state === 'ready'
      ? context.set(change(model, { problem: undefined })).run(DisconnectT3.make({}))
      : model;
  }),
};
