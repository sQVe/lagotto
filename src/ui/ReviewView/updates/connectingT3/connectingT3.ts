import { RefocusSetting } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import { ConnectT3, DisconnectT3, FindT3 } from './hostT3.ts';

const change = (model: Ready, changes: Partial<Ready['t3']>): Ready => ({
  ...model,
  t3: { ...model.t3, ...changes },
});

/** Connects Lagotto to T3 in Settings. */
export const connectingT3Updates = {
  FoundT3: ReviewDefinition.update('FoundT3', ({ model }, { state, problem }) =>
    model.state === 'ready'
      ? change(model, { state, ...(problem !== undefined && { problem }) })
      : model,
  ),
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

    // What the reader pressed or typed in is gone, or could not hold the focus meanwhile.
    return context
      .set(change(model, answered))
      .run(FindT3.make({}), RefocusSetting.make({ setting: 't3' }));
  }),
  PressedDisconnectT3: ReviewDefinition.update('PressedDisconnectT3', (context) => {
    const { model } = context;

    return model.state === 'ready'
      ? context.set(change(model, { problem: undefined })).run(DisconnectT3.make({}))
      : model;
  }),
};
