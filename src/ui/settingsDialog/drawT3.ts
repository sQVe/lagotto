import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { AwayBranch, OtherComputer, T3State } from '../../core/t3/work.ts';
import { button } from '../../kit/controls/button.ts';
import { switchControl } from '../../kit/controls/switch.ts';

interface T3Page<M> extends T3Connection {
  /** What finds the button, for the command menu. */
  readonly id: string;
  readonly typedCode: (code: string) => M;
  readonly connected: M;
  readonly disconnected: M;
  readonly followId: string;
  readonly turnedFollow: (isOn: boolean) => M;
}

interface CodeField {
  /** What finds the field, for the command menu. */
  readonly id?: string;
  /** Tells one field from the other. */
  readonly label: string;
  /** What the button says. */
  readonly action: string;
}

/** What Settings knows about the connection to T3. */
export const T3Connection = Schema.Struct({
  /** Nothing until the host has looked. */
  state: Schema.UndefinedOr(T3State),
  isConnecting: Schema.Boolean,
  /** The code or link from T3 that the reader types. */
  code: Schema.String,
  problem: Schema.UndefinedOr(Schema.String),
  /** Why the saved sign-in does not count. */
  fileProblem: Schema.UndefinedOr(Schema.String),
  others: Schema.Array(OtherComputer),
  /** How often the reader connected or disconnected, after which older answers do not count. */
  answers: Schema.Int,
  follow: Schema.Struct({
    /** Whether the reader wants Lagotto to go along. */
    isOn: Schema.Boolean,
    /** When the thread was opened in T3 that Lagotto last went to, or found when it started. */
    followed: Schema.UndefinedOr(Schema.Finite),
    isAsking: Schema.Boolean,
    problem: Schema.UndefinedOr(Schema.String),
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
  others: [],
  answers: 0,
  follow: {
    isOn: false,
    followed: undefined,
    isAsking: false,
    problem: undefined,
    offer: undefined,
  },
};

export const connectName = 'Connect to T3';
export const followName = 'Follow T3';

const howToConnect =
  'In T3, go to Settings, Sharing & access and create a “Read only” link for this computer. Paste it here.';

const unknownAnswer = 'answers in a way that this version of Lagotto does not know.';

export const about: Record<T3State, string> = {
  missing: 'T3 does not run on this computer. Start T3, and open Settings again.',
  stopped: 'T3 does not answer now. Lagotto goes on once it does.',
  changed: 'T3 ' + unknownAnswer,
  off:
    'Shows what T3 works on beside your branches. Lagotto cannot change your threads. ' +
    howToConnect,
  on: 'Connected. Lagotto can read your threads, and cannot change them.',
  ended: 'T3 no longer takes the sign-in. ' + howToConnect,
};

const aboutOthers =
  'Lagotto can also show threads on another computer that you use in T3. Create a “Read only” link for that computer, and paste its code here.';

/** Says whether Lagotto can read the threads of another computer, or why not. */
export const aboutOther = ({ name, state }: OtherComputer): string => {
  if (state === 'on') {
    return 'Connected to ' + name + '.';
  }

  if (state === 'ended') {
    return name + ' no longer takes the sign-in. Create a new link for it in T3.';
  }

  return name + ' ' + (state === 'changed' ? unknownAnswer : 'does not answer now.');
};

/** Whether T3 on this computer took a sign-in that it did not end. */
export const isSignedIn = ({ state }: Pick<T3Connection, 'state'>): boolean =>
  state === 'on' || state === 'stopped' || state === 'changed';

const describe = ({ state, isConnecting }: T3Connection) => {
  if (isConnecting && !isSignedIn({ state })) {
    return 'Connecting to T3…';
  }

  return state === undefined ? 'Looking for T3…' : about[state];
};

/** A field for what T3 gives, and the button that sends it. */
const drawCode = <M>(h: Html.H<M>, page: T3Page<M>, { id, label, action }: CodeField) => {
  const { code, isConnecting, typedCode, connected } = page;
  const isReady = !isConnecting && code.trim() !== '';
  const disabled = isReady ? undefined : '';

  return [
    Input(h, { props: { value: code }, onUpdate: ({ value }) => typedCode(value) })
      .class('settingField')
      .attr('id', id)
      .attr('type', 'text')
      .attr('aria-label', label)
      .attr('placeholder', 'Link or code from T3')
      .attr('autocomplete', 'off')
      .attr('autocapitalize', 'off')
      .attr('spellcheck', 'false')
      .on('keydown', ({ key, composing }) =>
        isReady && key === 'Enter' && !composing ? connected : undefined,
      ),
    button(h, 'small', connected).attr('disabled', disabled).children(action),
  ];
};

const drawProblem = <M>(h: Html.H<M>, problem: string | undefined) =>
  problem === undefined
    ? null
    : h.p.class('settingProblem', 'settingAbout').attr('role', 'alert').children(problem);

const drawText = <M>(
  h: Html.H<M>,
  name: string,
  texts: readonly string[],
  problem: string | undefined,
) =>
  h.div.class('settingText').children(
    h.div.class('settingName').children(name),
    texts.map((text) => h.p.class('settingAbout').children(text)),
    drawProblem(h, problem),
  );

const drawHere = <M>(h: Html.H<M>, page: T3Page<M>) => {
  const { id, state, isConnecting, others, disconnected } = page;
  const isMissing = state === undefined || state === 'missing';

  const drawDisconnect = (own?: string) =>
    button(h, 'small', disconnected).attr('id', own).children('Disconnect');

  if (isSignedIn(page)) {
    return drawDisconnect(id);
  }

  const connect =
    isMissing && !isConnecting
      ? [button(h, 'small', page.connected).attr('id', id).attr('disabled', '').children('Connect')]
      : drawCode(h, page, { id, label: 'Link or code from T3', action: 'Connect' });

  // The reader must be able to disconnect the others too.
  return others.length > 0 ? [...connect, drawDisconnect()] : connect;
};

const drawOthers = <M>(h: Html.H<M>, page: T3Page<M>) => {
  const { others, problem } = page;
  const isHere = isSignedIn(page);

  if (!isHere && others.length === 0) {
    return null;
  }

  const texts = [...others.map(aboutOther), ...(isHere ? [aboutOthers] : [])];
  const wrong = isHere ? problem : undefined;
  const label = 'Link or code from T3 on another computer';
  const adding = isHere ? drawCode(h, page, { label, action: 'Add' }) : null;

  return h.div.class('setting').children(drawText(h, 'Other computers', texts, wrong), adding);
};

const drawFollow = <M>(h: Html.H<M>, page: T3Page<M>) => {
  const { followId: id, follow, others, turnedFollow } = page;
  const canFollow = isSignedIn(page) || others.length > 0;
  const text = 'Open a thread in T3, and Lagotto shows its branch.';
  const texts = [text, ...(canFollow ? [] : ['Connect to T3 first.'])];

  return h.div.class('setting').children(
    drawText(h, followName, texts, follow.problem),
    switchControl(h, {
      id,
      label: followName,
      on: canFollow && follow.isOn,
      turned: turnedFollow,
      disabled: !canFollow,
    }),
  );
};

/** The page of Settings where the reader connects Lagotto to T3. */
export const drawT3 = <M>(h: Html.H<M>, page: T3Page<M>): View.Content<M> => {
  const { problem, fileProblem } = page;
  const wrong = isSignedIn(page) ? fileProblem : (problem ?? fileProblem);

  return h.div
    .class('settingsCard')
    .children(
      h.div
        .class('setting')
        .children(
          drawText(h, connectName, [describe(page)], wrong).attr('aria-live', 'polite'),
          drawHere(h, page),
        ),
      drawOthers(h, page),
      drawFollow(h, page),
    );
};
