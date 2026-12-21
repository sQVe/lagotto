import { Effect, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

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
    const source = model.rendered ? 'false' : 'true';
    const rendered = model.rendered ? 'true' : 'false';

    const error = model.error
      ? h.p.attr('role', 'alert').children('Could not save your preference.')
      : null;

    return h.div.class('settings').children(
      h.button
        .attr('aria-haspopup', 'dialog')
        .on('click', SettingsMessage.ClickedSettings())
        .children('Settings'),
      h.dialog
        .modal(model.open)
        .attr('aria-labelledby', 'settings-title')
        .on('cancel', SettingsMessage.ClosedSettings())
        .children(
          h.div.class('settingsBody').children(
            h.button
              .class('back')
              .on('click', SettingsMessage.ClosedSettings())
              .children('Back to review'),
            h.h1.attr('id', 'settings-title').children('Settings'),
            h.div.class('setting').children(
              h.div(
                h.h2.attr('id', 'markdown-label').children('Default Markdown view'),
                h.p('Applies when you open or reload a review.'),
              ),
              h.div
                .class('choices')
                .attr('role', 'group')
                .attr('aria-labelledby', 'markdown-label')
                .children(
                  h.button
                    .attr('aria-pressed', source)
                    .on('click', SettingsMessage.ChoseDefault({ rendered: false }))
                    .children('Source'),
                  h.button
                    .attr('aria-pressed', rendered)
                    .on('click', SettingsMessage.ChoseDefault({ rendered: true }))
                    .children('Rendered'),
                ),
            ),
            error,
          ),
        ),
    );
  },
});

export const Settings = SettingsNoDeps.pipe(Component.provide(MarkdownPreference.layer));
