import { icons } from '../../kit/icons/icons.ts';
import { openProjectName, projectSettingsName } from '../commands.ts';
import { CommandMenuMessage } from './messages.ts';
import { synonyms } from './synonyms.ts';

interface ProjectRow {
  readonly label: string;
  readonly synonyms: string;
  readonly icon: string;
  readonly disabled: boolean;
  readonly message: typeof CommandMenuMessage.Type;
}

/** The commands that open another project, and the settings of the one on screen. */
export const describeProject = ({
  picksFolders,
}: {
  readonly picksFolders: boolean;
}): Record<'openProject' | 'projectSettings', ProjectRow> => ({
  openProject: {
    label: openProjectName,
    synonyms: synonyms.openProject,
    icon: icons.folderOpen,
    disabled: !picksFolders,
    message: CommandMenuMessage.PickedOpenProject(),
  },
  projectSettings: {
    label: projectSettingsName,
    synonyms: synonyms.projectSettings,
    icon: icons.settings,
    disabled: false,
    message: CommandMenuMessage.PickedSettings({ page: 'projects' }),
  },
});
