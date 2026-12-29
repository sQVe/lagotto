import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { AwayBranch, FollowedComputer, FollowState, T3State } from '../../core/t3/work.ts';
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
  readonly placeholder?: string;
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
    others: Schema.Array(FollowedComputer),
    /** The branch of the open thread, when only another computer has it. */
    offer: Schema.UndefinedOr(
      Schema.Struct({
        computer: Schema.String,
        ...AwayBranch.fields,
        /** Whether the reader took it, and it is on its way. */
        isTaken: Schema.Boolean,
        problem: Schema.UndefinedOr(Schema.String),
      }),
    ),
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
    others: [],
    offer: undefined,
  },
};

export const connectName = 'Connect to T3';
export const followName = 'Follow T3';

const howToGetCode =
  'In T3, go to Settings, Sharing & access and create a “Read only” link for this computer. Paste its code here.';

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

const aboutOthers =
  'Lagotto can also show the branch of a thread that runs on another computer. In T3, create a “Read only” link for that computer. Paste the whole link here.';

/** Says why Lagotto does not follow another computer now, or that it does. */
export const aboutOther = ({ name, state }: FollowedComputer): string => {
  if (state === 'ended') {
    return name + ' no longer takes the sign-in. Create a new link for it in T3.';
  }

  if (state === 'changed') {
    return name + ' answers in a way that this version of Lagotto does not know.';
  }

  return state === 'stopped' ? name + ' does not answer now.' : 'Follows ' + name + '.';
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
  { id, code, isAsking, label, placeholder = 'Code from T3', action, typed, sent }: CodeField<M>,
) => {
  const isReady = !isAsking && code.trim() !== '';
  const disabled = isReady ? undefined : '';

  return [
    Input(h, { props: { value: code }, onUpdate: ({ value }) => typed(value) })
      .class('settingField')
      .attr('id', id)
      .attr('type', 'text')
      .attr('aria-label', label)
      .attr('placeholder', placeholder)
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

const lacksSignIn = (state: FollowState) => state === 'never' || state === 'ended';

/** A code turns it on the first time, and a switch after that. */
const drawFollow = <M>(h: Html.H<M>, page: T3Page<M>) => {
  const { followId: id, follow, typedFollowCode, turnedFollow } = page;
  const { state = 'never', code, isAsking, others, fileProblem, problem = fileProblem } = follow;
  const needsCode = lacksSignIn(state);
  const canStart = state !== 'never' || isConnected(page);

  const hasOthers = canStart && !needsCode && state !== 'off';
  const sending = { code, isAsking, typed: typedFollowCode, sent: turnedFollow(true) };

  const start = (field: string) =>
    drawCode(h, { ...sending, id: field, label: 'Code from T3 to follow it', action: 'Follow' });

  const turn = () =>
    switchControl(h, {
      id,
      label: followName,
      on: canStart && state !== 'off',
      turned: turnedFollow,
      disabled: !canStart,
    });

  const text = canStart ? aboutFollow[state] : whatFollows + ' Connect to T3 first.';
  // Without the switch, the reader could not stop Lagotto from following the others.
  const starting = others.length === 0 ? start(id) : [...start(id + '-code'), turn()];
  const control = canStart && needsCode ? starting : turn();

  const row = (name: string, texts: readonly string[], wrong: string | undefined) =>
    h.div.class('settingText').children(
      h.div.class('settingName').children(name),
      texts.map((line) => h.p.class('settingAbout').children(line)),
      drawProblem(h, wrong),
    );

  const wrongHere = hasOthers ? fileProblem : problem;

  const first = h.div.class('setting').children(row(followName, [text], wrongHere), control);

  if (!hasOthers) {
    return [first];
  }

  const adding = drawCode(h, {
    ...sending,
    id: id + '-other',
    label: 'Link from T3 on another computer',
    placeholder: 'Link from T3',
    action: 'Add',
  });

  const texts = [...others.map(aboutOther), aboutOthers];

  return [
    first,
    h.div.class('setting').children(row('Other computers', texts, follow.problem), adding),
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
