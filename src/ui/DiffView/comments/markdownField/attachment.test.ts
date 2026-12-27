import { afterEach, beforeEach, expect, it } from '@effect/vitest';
import { Effect } from 'effect';
import { BrowserHost, HtmlKeyboard, HtmlSubscription } from 'effect/ui/html';
import { vi } from 'vitest';

import { commands, hotkey } from '../../../commands.ts';
import { Attachment } from './attachment.ts';

class FakeElement extends EventTarget {
  readonly ownerDocument: FakePage;
  readonly tag: string;
  readonly dataset = {};
  isConnected = false;

  constructor(ownerDocument: FakePage, tag: string) {
    super();
    this.ownerDocument = ownerDocument;
    this.tag = tag;
  }

  append(...children: readonly FakeElement[]) {
    for (const child of children) {
      child.isConnected = this.isConnected;
    }
  }

  remove() {
    this.isConnected = false;
  }

  showModal() {}

  close() {
    this.dispatchEvent(new Event('close'));
  }

  focus() {}
}

class FakePage extends EventTarget {
  readonly defaultView = null;
  readonly body = new FakeElement(this, 'body');
  readonly drawn: FakeElement[] = [];

  constructor() {
    super();
    this.body.isConnected = true;
  }

  createElement(tag: string) {
    const element = new FakeElement(this, tag);

    this.drawn.push(element);

    return element;
  }

  drawnAs(tag: string) {
    return this.drawn.find((element) => element.tag === tag);
  }
}

let page = new FakePage();

beforeEach(() => {
  page = new FakePage();
  vi.stubGlobal('document', page);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect('hotkeys do nothing behind an enlarged picture, and work again once it closes', () =>
  Effect.gen(function* () {
    const events = yield* HtmlSubscription.GlobalEvents;
    const run = HtmlKeyboard.shortcuts(hotkey(commands.queue, 'moved to the queue'));
    const ran: string[] = [];

    // The host gives a listener its payload untyped.
    events.listen('document', 'keydown', { capture: false }, (payload) => {
      const message = run(payload as Parameters<typeof run>[0]);

      if (message !== undefined) {
        ran.push(message);
      }
    });

    const press = () => {
      page.dispatchEvent(Object.assign(new Event('keydown'), { key: commands.queue.key }));
    };

    const picture = Promise.resolve('data:,');

    new Attachment({ path: '/red.png', name: 'red.png', isPicture: true }, () => picture).toDOM();
    yield* Effect.promise(() => picture);
    page.drawnAs('button')?.dispatchEvent(new Event('click'));

    const dialog = page.drawnAs('dialog');

    expect(dialog?.isConnected).toBe(true);
    press();
    expect(ran).toEqual([]);

    dialog?.close();
    press();
    expect(ran).toEqual(['moved to the queue']);
  }).pipe(Effect.provide(BrowserHost.layer())),
);
