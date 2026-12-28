import { Cause, Effect, Exit, Scope } from 'effect';
import { BrowserHost } from 'effect/ui/html';

import { watchPointing } from '../../src/app/pointing.ts';
import { buttonElement } from '../../src/kit/controls/button.ts';
import type { Example } from '../../src/kit/example.ts';
import { iconElement } from '../../src/kit/icons/iconElement.ts';
import { icons } from '../../src/kit/icons/icons.ts';
import { setTip, Tooltip } from '../../src/kit/overlays/Tooltip.ts';
import { plural } from '../../src/kit/plural.ts';
import { groups } from './examples.ts';
import type { Component } from './examples.ts';
import { drawReference, referenceNames } from './reference.ts';
import { applyTheme, pickedTheme, pickTheme, themes } from './theme.ts';

interface Row {
  readonly element: HTMLElement;
  readonly draw: Effect.Effect<boolean>;
  readonly reset: HTMLButtonElement;
}

const find = (id: string) => {
  const element = document.getElementById(id);

  if (!element) {
    throw new Error(`The page has no element with the id "${id}".`);
  }

  return element;
};

const page = find('library');
const query = new URLSearchParams(location.search);

const make = (tag: string, className: string, ...children: readonly (Node | string)[]) => {
  const element = document.createElement(tag);

  element.className = className;
  element.append(...children);

  return element;
};

const link = (className: string, text: string, parameter: string, value: string) => {
  const element = document.createElement('a');

  element.className = className;
  element.href = '?' + new URLSearchParams({ [parameter]: value }).toString();
  element.textContent = text;

  return element;
};

/** From `numberField` to "Number field". */
const words = (name: string) => {
  const spaced = name.replaceAll(/[A-Z]/gu, (letter) => ' ' + letter.toLowerCase()).trim();

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const drawMenu = (current: string) => {
  const reference = { name: 'Reference', pages: referenceNames };

  const all = [
    ...groups.map(({ name, components }) => ({ name, pages: components.map((one) => one.name) })),
    reference,
  ];

  const sections = all.map(({ name, pages }) => {
    const links = pages.map((shown) => {
      const item = link('libraryItem', words(shown), 'component', shown);

      if (shown === current) {
        item.setAttribute('aria-current', 'page');
      }

      return item;
    });

    return make('section', 'libraryGroup', make('h2', 'libraryGroupName', name), ...links);
  });

  find('menu').append(...sections);
};

const themeButtons = (changed?: () => void) => {
  const group = make('div', 'libraryThemes');

  const showPicked = () => {
    for (const button of group.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.textContent === pickedTheme()));
    }
  };

  const buttons = themes.map((theme) =>
    buttonElement('small', theme, () => {
      pickTheme(theme);
      showPicked();
      changed?.();
    }),
  );

  group.append(...buttons);
  showPicked();
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Theme');

  return group;
};

const problem = (text: string) => {
  const element = make('p', 'libraryProblem', text);

  element.setAttribute('role', 'alert');

  return element;
};

const rowOf = ({ name, shows, width, mount }: Example, used: () => void): Row => {
  const [component = '', state = ''] = name.split('/');
  const title = link('libraryState', words(state), 'example', name);
  const caption = make('div', 'libraryCaption', title, make('p', 'libraryNote', shows));
  const stage = make('div', 'libraryStage');
  const element = make('section', 'libraryRow', caption, stage);
  let scope = Scope.makeUnsafe();

  element.dataset['example'] = name;
  element.setAttribute('aria-label', `${words(component)}, ${words(state)}`);
  stage.dataset['width'] = width ?? 'usual';

  const draw = Effect.gen(function* () {
    yield* Scope.close(scope, Exit.void);
    scope = yield* Scope.make();

    const box = make('div', 'libraryBox');

    stage.replaceChildren(box, reset);
    reset.hidden = true;

    const drawn = yield* mount(box).pipe(Scope.provide(scope), Effect.exit);

    // A view that throws is drawn as nothing, and its mount succeeds.
    if (Exit.isSuccess(drawn) && box.childElementCount > 0) {
      return true;
    }

    const reason = Exit.isFailure(drawn) ? Cause.pretty(drawn.cause) : 'The console may say why.';

    box.replaceChildren(problem('This example failed. ' + reason));

    return false;
  });

  const reset = buttonElement('icon', '', () => {
    Effect.runFork(draw);
    title.focus();
    used();
  });

  reset.classList.add('libraryReset');
  reset.ariaLabel = 'Reset';
  reset.append(iconElement(icons.reset));
  setTip(reset, 'Reset');

  const use = ({ target }: Event) => {
    const isInside = target instanceof Element && target.closest('.libraryBox') !== null;

    if (isInside && !target.matches('.libraryBox')) {
      reset.hidden = false;
      used();
    }
  };

  // Before the example hears it, because it may then replace the pressed element.
  stage.addEventListener('click', use, { capture: true });
  stage.addEventListener('contextmenu', use, { capture: true });
  stage.addEventListener('input', use, { capture: true });

  stage.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Tab' && event.key !== 'Shift') {
        use(event);
      }
    },
    { capture: true },
  );

  return { element, draw, reset };
};

const drawExamples = (examples: readonly Example[], heading: HTMLElement) => {
  const changed = () => rows.filter(({ reset }) => !reset.hasAttribute('hidden'));

  const resetAll = buttonElement('small', 'Reset all', () => {
    for (const { reset } of changed()) {
      reset.click();
    }
  });

  const showResetAll = () => {
    resetAll.hidden = changed().length < 2;
  };

  const rows: readonly Row[] = examples.map((example) => rowOf(example, showResetAll));

  resetAll.hidden = true;
  heading.append(resetAll);
  page.append(...rows.map((row) => row.element));

  return Effect.forEach(rows, ({ draw }) => draw).pipe(
    Effect.map((drawn) => !drawn.includes(false)),
  );
};

const drawHeading = (name: string, note: string, themeChanged?: () => void) => {
  const title = make('h1', 'libraryTitle', words(name));
  const heading = make('header', 'libraryHeading', title, make('p', 'libraryNote', note));

  page.append(heading);
  heading.append(themeButtons(themeChanged));
  document.title = `${words(name)} · Lagotto UI library`;

  return heading;
};

const components: readonly Component[] = groups.flatMap((group) => group.components);

const firstComponent = components[0]?.name ?? '';

const drawPage = () => {
  const wanted = query.get('example');

  const [name = firstComponent] = wanted?.split('/') ?? [query.get('component') ?? undefined];
  const tokens = drawReference(name);

  drawMenu(name);

  if (tokens) {
    const list = make('div', 'libraryTokens', ...tokens);

    drawHeading(name, 'From src/kit/style', () => {
      list.replaceChildren(...(drawReference(name) ?? []));
    });

    page.append(list);

    return Effect.succeed(true);
  }

  const { examples: all } = components.find((one) => one.name === name) ?? { examples: [] };
  const examples = wanted === null ? all : all.filter((example) => example.name === wanted);

  if (examples.length === 0) {
    page.append(problem(`The library has nothing with the name "${wanted ?? name}".`));

    return Effect.succeed(false);
  }

  const count = plural(all.length, 'state');
  const isPart = examples.length < all.length;
  const note = isPart ? 'One of ' + count : count;
  const heading = drawHeading(name, note);

  if (isPart) {
    heading.append(link('libraryLink', 'Show all', 'component', name));
  }

  return drawExamples(examples, heading);
};

applyTheme();
watchPointing();

const main = Effect.gen(function* () {
  yield* BrowserHost.mountEffect(Tooltip, {}, find('tooltip'), { head: false });
  yield* Effect.promise(() => document.fonts.ready);

  // Scripts wait for this mark before they read the page.
  page.dataset['library'] = (yield* drawPage()) ? 'ready' : 'failed';

  return yield* Effect.never;
}).pipe(Effect.scoped, Effect.tapCause(Effect.logError));

Effect.runFork(main);
