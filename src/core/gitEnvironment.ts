// Git hooks export these even when the child names a different checkout with -C.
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
    GIT_OPTIONAL_LOCKS: '0',
  },
};
