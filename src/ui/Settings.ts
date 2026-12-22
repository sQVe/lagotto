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
      button(h, 'outline', SettingsMessage.ClickedSettings())
        .attr('aria-haspopup', 'dialog')
        .children('Settings'),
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
