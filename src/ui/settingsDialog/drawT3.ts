import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { T3State } from '../../core/t3/work.ts';
import { button } from '../../kit/controls/button.ts';

interface T3Page<M> extends T3Connection {
  /** What finds the button, for the command menu. */
  readonly id: string;
  readonly typedCode: (code: string) => M;
  readonly connected: M;
  readonly disconnected: M;
}

interface CodeField<M> {
  readonly id: string;
  readonly code: string;
  readonly isAsking: boolean;
  /** What the button says. */
  readonly action: string;
  readonly typed: (code: string) => M;
  readonly sent: M;
}

/** What Settings knows about the connection to T3. */
export const T3Connection = Schema.Struct({
  /** Nothing until the host has looked. */
  state: Schema.UndefinedOr(T3State),
  isConnecting: Schema.Boolean,
  /** The code from T3 that the reader types. */
  code: Schema.String,
  problem: Schema.UndefinedOr(Schema.String),
  /** Why the saved sign-in does not count. */
  fileProblem: Schema.UndefinedOr(Schema.String),
  /** The other computers that T3 tells about, by name. */
  computers: Schema.Array(Schema.String),
  /** How often the reader connected or disconnected, after which older answers do not count. */
  answers: Schema.Int,
});

type T3Connection = typeof T3Connection.Type;

export const unaskedT3: T3Connection = {
  state: undefined,
  isConnecting: false,
  code: '',
  problem: undefined,
  fileProblem: undefined,
  computers: [],
  answers: 0,
};

export const connectName = 'Connect to T3';

const howToConnect =
  'In T3, go to Settings, Sharing & access and create a “Read only” link for this computer. Paste its code here.';

const about: Record<T3State, string> = {
  missing: 'T3 does not run on this computer. Start T3, and open Settings again.',
  stopped: 'Connected, but T3 does not answer now.',
  off:
    'Shows what T3 works on beside your branches, also on the computers that are linked in T3. One link is enough for all. Lagotto cannot change your threads. ' +
    howToConnect,
  on: 'Connected. Lagotto can read your threads, and cannot change them.',
  ended: 'T3 no longer lets Lagotto in. ' + howToConnect,
};

const describe = ({ state, isConnecting, computers }: T3Connection) => {
  if (isConnecting) {
    return 'Connecting to T3…';
  }

  if (state === undefined) {
    return 'Looking for T3…';
  }

  const isOn = state === 'on' && computers.length > 0;

  return isOn ? about.on + ' Also shows ' + computers.join(', ') + '.' : about[state];
};

const isConnected = ({ state, isConnecting }: T3Connection) => {
  const isSignedIn = state === 'on' || state === 'stopped';

  return isSignedIn && !isConnecting;
};

/** A field for a code from T3, and the button that sends it. */
const drawCode = <M>(h: Html.H<M>, { id, code, isAsking, action, typed, sent }: CodeField<M>) => {
  const isReady = !isAsking && code.trim() !== '';
  const disabled = isReady ? undefined : '';

  return [
    Input(h, { props: { value: code }, onUpdate: ({ value }) => typed(value) })
      .class('settingField')
      .attr('id', id)
      .attr('type', 'text')
      .attr('aria-label', 'Code from T3')
      .attr('placeholder', 'Code from T3')
      .attr('autocomplete', 'off')
      .attr('autocapitalize', 'off')
      .attr('spellcheck', 'false')
      .on('keydown', ({ key, composing }) =>
        isReady && key === 'Enter' && !composing ? sent : undefined,
      ),
    button(h, 'small', sent).attr('disabled', disabled).children(action),
  ];
};

/** The page of Settings where the reader connects Lagotto to T3. */
export const drawT3 = <M>(h: Html.H<M>, page: T3Page<M>): View.Content<M> => {
  const { id, state, isConnecting, code, fileProblem, problem = fileProblem } = page;
  const isMissing = state === undefined || state === 'missing';

  const drawAction = () => {
    if (isConnected(page)) {
      return button(h, 'small', page.disconnected).attr('id', id).children('Disconnect');
    }

    return isMissing && !isConnecting
      ? button(h, 'small', page.connected).attr('id', id).attr('disabled', '').children('Connect')
      : drawCode(h, {
          id,
          code,
          isAsking: isConnecting,
          action: 'Connect',
          typed: page.typedCode,
          sent: page.connected,
        });
  };

  const wrong =
    problem === undefined
      ? null
      : h.p.class('settingProblem', 'settingAbout').attr('role', 'alert').children(problem);

  return h.div
    .class('settingsCard')
    .children(
      h.div
        .class('setting')
        .children(
          h.div
            .class('settingText')
            .children(
              h.div.class('settingName').children(connectName),
              h.p.class('settingAbout').attr('role', 'status').children(describe(page)),
              wrong,
            ),
          drawAction(),
        ),
    );
};
