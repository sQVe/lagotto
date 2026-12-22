import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { Logo, LogoMessage } from './Logo.ts';

it.effect('sniffs once per click and ignores clicks until the sniff ends', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(Logo, {});

    story.send(LogoMessage.ClickedLogo());
    expect(story.model.sniffing).toBe(true);

    story.keepPending(HtmlCommand.WaitForAnimations).send(LogoMessage.ClickedLogo());

    story
      .expectExact(HtmlCommand.WaitForAnimations)
      .resolve(HtmlCommand.WaitForAnimations, { found: true });

    expect(story.model.sniffing).toBe(false);
  }),
);
