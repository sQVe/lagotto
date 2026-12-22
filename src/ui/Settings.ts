import { Effect, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { button } from '../kit/button.ts';
import { choice } from '../kit/choice.ts';
import { preferred, saveDefault } from '../kit/markdownPreference.ts';

export const SettingsMessage = UiSchema.TaggedEnum({
  ClickedSettings: {},
  ClosedSettings: {},
  ChoseDefault: { rendered: Schema.Boolean },
  LoadedDefault: { rendered: Schema.Boolean },
  SavedDefault: { rendered: Schema.Boolean },
  FailedSave: {},
});

export class MarkdownPreference extends Command.Service<MarkdownPreference>()(
  'lagotto/ui/MarkdownPreference',
  {
    args: { rendered: Schema.optionalKey(Schema.Boolean) },
    success: SettingsMessage,
  },
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ rendered }) =>
      Effect.sync(() => {
        if (rendered === undefined) {
          return SettingsMessage.LoadedDefault({ rendered: preferred() });
        }

        if (saveDefault(rendered)) {
          return SettingsMessage.SavedDefault({ rendered });
        }

        return SettingsMessage.FailedSave();
      }),
    ),
  );
}

const gear =
  'M6.6 3.1L6.8 1.2L9.2 1.2L9.4 3.1L10.5 3.6L12.0 2.4L13.6 4.0L12.4 5.5L12.9 6.6L14.8 6.8L14.8 9.2L12.9 9.4L12.4 10.5L13.6 12.0L12.0 13.6L10.5 12.4L9.4 12.9L9.2 14.8L6.8 14.8L6.6 12.9L5.5 12.4L4.0 13.6L2.4 12.0L3.6 10.5L3.1 9.4L1.2 9.2L1.2 6.8L3.1 6.6L3.6 5.5L2.4 4.0L4.0 2.4L5.5 3.6Z';

export const SettingsNoDeps = Html.component({
  name: 'Settings',
  props: Schema.Struct({}),
  model: Schema.Struct({ open: Schema.Boolean, rendered: Schema.Boolean, error: Schema.Boolean }),
  message: SettingsMessage,
}).make({
  init: () => ({ open: false, rendered: true, error: false }),
  update: {
    ClickedSettings: (context) => context.run(MarkdownPreference.make({})),
    ClosedSettings: ({ model }) => ({ ...model, open: false }),
    ChoseDefault: (context, { rendered }) => context.run(MarkdownPreference.make({ rendered })),
    LoadedDefault: (_, { rendered }) => ({ open: true, rendered, error: false }),
    SavedDefault: ({ model }, { rendered }) => ({ ...model, rendered, error: false }),
    FailedSave: ({ model }) => ({ ...model, error: true }),
  },
  view: (h, model) => {
    const error = model.error
      ? h.p.class('settingError').attr('role', 'alert').children('Could not save your preference.')
      : null;

    return h.div.class('settings').children(
      button(h, 'icon', SettingsMessage.ClickedSettings())
        .attr('aria-haspopup', 'dialog')
        .attr('aria-label', 'Settings')
        .attr('title', 'Settings')
        .children(
          h.svg
            .class('settingsIcon')
            .attr('viewBox', '0 0 16 16')
            .attr('aria-hidden', 'true')
            .children(
              h.path.attr('d', gear),
              h.circle.attr('cx', '8').attr('cy', '8').attr('r', '2.2'),
            ),
        ),
      h.dialog
        .class('settingsPage')
        .modal(model.open)
        .attr('aria-labelledby', 'settings-title')
        .on('cancel', SettingsMessage.ClosedSettings())
        .children(
          h.div.class('settingsBody').children(
            button(h, 'link', SettingsMessage.ClosedSettings())
              .class('settingsBack')
              .children('Back to review'),
            h.h1.class('settingsHeading').attr('id', 'settings-title').children('Settings'),
            h.div.class('setting').children(
              h.div(
                h.h2
                  .class('settingName')
                  .attr('id', 'markdown-label')
                  .children('Default Markdown view'),
                h.p.class('settingHelp').children('Applies when you open or reload a review.'),
              ),
              choice(h, 'markdown-label', [
                {
                  label: 'Source',
                  selected: !model.rendered,
                  message: SettingsMessage.ChoseDefault({ rendered: false }),
                },
                {
                  label: 'Rendered',
                  selected: model.rendered,
                  message: SettingsMessage.ChoseDefault({ rendered: true }),
                },
              ]),
            ),
            error,
          ),
        ),
    );
  },
});

export const Settings = SettingsNoDeps.pipe(Component.provide(MarkdownPreference.layer));
