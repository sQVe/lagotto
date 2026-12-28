// A hook's GIT_DIR or GIT_INDEX_FILE can override -C and point Git at another checkout.
export const gitEnvironment = {
  extendEnv: true,
  env: {
    GIT_DIR: undefined,
    GIT_WORK_TREE: undefined,
    GIT_INDEX_FILE: undefined,
    GIT_COMMON_DIR: undefined,
    GIT_OBJECT_DIRECTORY: undefined,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: undefined,
    GIT_PREFIX: undefined,
    GIT_SHALLOW_FILE: undefined,
    GIT_GRAFT_FILE: undefined,
    GIT_CONFIG_PARAMETERS: undefined,
    GIT_CONFIG_COUNT: undefined,
    // Nobody sees a question that Git asks in a terminal, and it would wait for an answer.
    GIT_TERMINAL_PROMPT: '0',
    // Avoid locking the index for a refresh that could block the reader's Git commands.
    GIT_OPTIONAL_LOCKS: '0',
  },
};
