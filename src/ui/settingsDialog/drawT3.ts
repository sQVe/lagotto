import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { FollowState, T3State } from '../../core/t3/work.ts';
import { button } from '../../kit/controls/button.ts';
import { switchControl } from '../../kit/controls/switch.ts';

interface T3Page<M> extends T3Connection {
  /** What finds the button, for the command menu. */
  readonly id: string;
  readonly typedCode: (code: string) => M;
  readonly connected: M;
  readonly disconnected: M;
  readonly followId: string;
  readonly typedFollowCode: (code: string) => M;
  readonly turnedFollow: (isOn: boolean) => M;
}

interface CodeField<M> {
  readonly id: string;
  readonly code: string;
  readonly isAsking: boolean;
  /** Tells one field from the other. */
  readonly label: string;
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
  /** How often the reader connected or disconnected, after which older answers do not count. */
  answers: Schema.Int,
  follow: Schema.Struct({
    /** Nothing until the host has looked. */
    state: Schema.UndefinedOr(FollowState),
    /** When the thread was opened in T3 that Lagotto last went to, or found when it started. */
    followed: Schema.UndefinedOr(Schema.Finite),
    isAsking: Schema.Boolean,
    code: Schema.String,
    problem: Schema.UndefinedOr(Schema.String),
    /** Why the saved sign-in does not count. */
    fileProblem: Schema.UndefinedOr(Schema.String),
  }),
});

type T3Connection = typeof T3Connection.Type;

export const unaskedT3: T3Connection = {
  state: undefined,
  isConnecting: false,
  code: '',
  problem: undefined,
  fileProblem: undefined,
  answers: 0,
  follow: {
    state: undefined,
    followed: undefined,
    isAsking: false,
    code: '',
    problem: undefined,
    fileProblem: undefined,
  },
};

export const connectName = 'Connect to T3';
export const followName = 'Follow T3';

const howToGetCode =
  'In T3, go to Settings, Sharing & access and create a link that is “Read only”. Paste its code here.';

const whatFollows = 'Open a thread on this computer in T3, and Lagotto shows its branch.';

const howToFollow = 'It needs a code of its own. ' + howToGetCode;

export const aboutFollow: Record<FollowState, string> = {
  never: whatFollows + ' ' + howToFollow,
  off: whatFollows,
  on: whatFollows,
  stopped: 'T3 does not answer now. Lagotto follows again once it does.',
  changed: 'T3 answers in a way that this version of Lagotto does not know.',
  ended: 'T3 no longer takes the sign-in. ' + howToFollow,
};

const about: Record<T3State, string> = {
  missing: 'T3 does not run on this computer. Start T3, and open Settings again.',
  stopped: 'Connected, but T3 does not answer now.',
  off:
    'Shows beside each branch whether T3 needs you, works or is idle, also on computers that are linked in T3. Lagotto cannot change your threads. ' +
    howToGetCode,
  on: 'Connected. Lagotto can read your threads, and cannot change them.',
  ended: 'T3 no longer lets Lagotto in. ' + howToGetCode,
};

const describe = ({ state, isConnecting }: T3Connection) => {
  if (isConnecting) {
    return 'Connecting to T3…';
  }

  return state === undefined ? 'Looking for T3…' : about[state];
};

const isConnected = ({ state, isConnecting }: T3Connection) => {
  const isSignedIn = state === 'on' || state === 'stopped';

  return isSignedIn && !isConnecting;
};

/** A field for a code from T3, and the button that sends it. */
const drawCode = <M>(
  h: Html.H<M>,
  { id, code, isAsking, label, action, typed, sent }: CodeField<M>,
) => {
  const isReady = !isAsking && code.trim() !== '';
  const disabled = isReady ? undefined : '';

  return [
    Input(h, { props: { value: code }, onUpdate: ({ value }) => typed(value) })
      .class('settingField')
      .attr('id', id)
      .attr('type', 'text')
      .attr('aria-label', label)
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

const drawProblem = <M>(h: Html.H<M>, problem: string | undefined) =>
  problem === undefined
    ? null
    : h.p.class('settingProblem', 'settingAbout').attr('role', 'alert').children(problem);

/** A code turns it on the first time, and a switch after that. */
const drawFollow = <M>(h: Html.H<M>, page: T3Page<M>): View.Content<M> => {
  const { followId: id, follow, typedFollowCode, turnedFollow } = page;
  const { state = 'never', code, isAsking, fileProblem, problem = fileProblem } = follow;
  const needsCode = state === 'never' || state === 'ended';
  const canStart = state !== 'never' || isConnected(page);

  const start = () =>
    drawCode(h, {
      id,
      code,
      isAsking,
      label: 'Code from T3 to follow it',
      action: 'Follow',
      typed: typedFollowCode,
      sent: turnedFollow(true),
    });

  const turn = () =>
    switchControl(h, {
      id,
      label: followName,
      on: canStart && state !== 'off',
      turned: turnedFollow,
      disabled: !canStart,
    });

  const text = canStart ? aboutFollow[state] : whatFollows + ' Connect to T3 first.';
  const control = canStart && needsCode ? start() : turn();

  return h.div
    .class('setting')
    .children(
      h.div
        .class('settingText')
        .children(
          h.div.class('settingName').children(followName),
          h.p.class('settingAbout').children(text),
          drawProblem(h, problem),
        ),
      control,
    );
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
          label: 'Code from T3',
          action: 'Connect',
          typed: page.typedCode,
          sent: page.connected,
        });
  };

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
              drawProblem(h, problem),
            ),
          drawAction(),
        ),
      drawFollow(h, page),
    );
};
