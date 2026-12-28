import { Effect, Schema } from 'effect';
import type { Scope } from 'effect';
import type { Component, View } from 'effect/ui';
import { UiSchema } from 'effect/ui';
import { BrowserHost, Html } from 'effect/ui/html';
import { HtmlPlay } from 'effect/ui/html/testing';
import type { Play, TestHost } from 'effect/ui/testing';

/** One state of a component, as the UI library shows it. */
export interface Example {
  /** The component and the state, such as `Button/disabled`. */
  readonly name: string;
  /** What a person must see. */
  readonly shows: string;
  /** How wide its box is, when the usual width says too little. */
  readonly width?: 'narrow' | 'wide';
  readonly mount: (container: HTMLElement) => Effect.Effect<unknown, never, Scope.Scope>;
  /** Draws it without a browser. Code that builds DOM nodes needs a real one. */
  readonly play?: Effect.Effect<
    TestHost.TestElement,
    Play.StepError,
    TestHost.TestHost | Scope.Scope
  >;
}

interface Built {
  readonly element: HTMLElement;
  /** Frees what the element holds when the example goes away. */
  readonly close?: () => void;
}

type Draw<A> = (
  h: Html.H<{ readonly _tag: 'Changed'; readonly value: A }>,
  value: A,
  change: (value: A) => { readonly _tag: 'Changed'; readonly value: A },
) => View.Content<{ readonly _tag: 'Changed'; readonly value: A }>;

/** One state of a component that takes no props. */
export const exampleOf = <
  Name extends string,
  Model,
  Message,
  Events,
  Elements extends View.Elements,
>(
  root: BrowserHost.HtmlRoot<Elements> &
    Component.Members<Name, object, Model, Message, Events, never, Elements>,
  state: string,
  shows: string,
): Example => ({
  name: `${root.definition.name}/${state}`,
  shows,
  mount: (container) => BrowserHost.mountEffect(root, {}, container, { key: state, head: false }),
  play: Effect.map(HtmlPlay.make(root, {}), (play) => play.root.container),
});

/** Examples of a view. Each holds one value, which the view can change. */
export const examplesOf =
  <A>(component: string, value: Schema.Codec<A>) =>
  (state: string, shows: string, start: A, draw: Draw<A>): Example => {
    const message = UiSchema.TaggedEnum({ Changed: { value } });

    const root = Html.component({
      name: component,
      props: Schema.Struct({}),
      model: Schema.Struct({ value }),
      message,
    }).make({
      init: () => ({ value: start }),
      update: { Changed: (_, { value: next }) => ({ value: next }) },
      view: (h, model) => draw(h, model.value, (next) => message.Changed({ value: next })),
    });

    return exampleOf(root, state, shows);
  };

/** Examples of code that builds DOM nodes. */
export const builtExamplesOf =
  (component: string) =>
  (
    state: string,
    shows: string,
    build: () => Built,
    width: Example['width'] = 'wide',
  ): Example => ({
    name: `${component}/${state}`,
    shows,
    width,
    mount: (container) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const built = build();

          container.append(built.element);

          return built;
        }),
        ({ close }) => Effect.sync(() => close?.()),
      ),
  });
