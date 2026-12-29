export interface FakeThread {
  readonly id: string;
  readonly project: string;
  readonly status: string;
  readonly branch: string | null;
  readonly folder?: string;
  readonly waitingForInput?: boolean;
  readonly relationship?: 'fork' | 'subagent';
  readonly delegatedFrom?: object;
  readonly settled?: boolean;
  /** When the reader last opened it. */
  readonly openedAt?: number;
}

/** One that T3 runs on. The first one is this one. */
export interface FakeComputer {
  readonly name: string;
  readonly projects: readonly {
    readonly id: string;
    readonly folder: string;
    readonly remote?: string;
  }[];
  readonly threads: readonly FakeThread[];
  readonly isAway?: boolean;
}

type Args = Readonly<Record<string, unknown>>;

/** T3 gives long lists in pages, and may give fewer than were asked for. */
const mostInPage = 2;

const pageOf = <A>(items: readonly A[], { cursor }: Args) => {
  const start = typeof cursor === 'number' ? cursor : 0;
  const end = start + mostInPage;

  return { items: items.slice(start, end), nextCursor: end < items.length ? end : null };
};

/** Answers the questions about threads as T3 does. An answer of nothing is an error. */
export const threadTools = (
  computers: readonly FakeComputer[],
  read: (thread: string) => void,
): readonly (readonly [string, (args: Args) => unknown])[] => {
  const at = ({ environmentId }: Args) =>
    environmentId === undefined
      ? computers[0]
      : computers.find(({ name, isAway }) => name === environmentId && isAway !== true);

  return [
    [
      't3_environment_links',
      () => ({
        links: computers.slice(1).map(({ name }) => ({
          environmentId: name,
          label: name,
          status: 'reachable',
        })),
      }),
    ],
    [
      't3_project_list',
      (args) => {
        const { items, nextCursor } = pageOf(at(args)?.projects ?? [], args);

        const projects = items.map(({ id, folder, remote }) => ({
          id,
          workspaceRoot: folder,
          repositoryIdentity: remote === undefined ? null : { canonicalKey: remote },
        }));

        return { projects, nextCursor };
      },
    ],
    [
      't3_thread_list',
      (args) => {
        const computer = at(args);

        if (computer === undefined) {
          return undefined;
        }

        const open = computer.threads.filter(({ settled }) => settled !== true);
        const { items, nextCursor } = pageOf(open, args);

        const threads = items.map(({ id, project, status, waitingForInput, ...others }) => ({
          threadId: id,
          projectId: project,
          status,
          // T3 leaves it out when it does not know.
          waitingForInput,
          relationshipToParent: others.relationship ?? null,
          delegatedFrom: others.delegatedFrom ?? null,
        }));

        return { threads, nextCursor };
      },
    ],
    [
      't3_thread_read',
      (args) => {
        const found = at(args)?.threads.find(({ id }) => id === args['threadId']);

        if (found === undefined) {
          return undefined;
        }

        read(found.id);

        return { thread: { branch: found.branch, worktreePath: found.folder ?? null } };
      },
    ],
  ];
};

/** Lists the threads of this computer as T3 does for its own apps. */
export const threadsForApps = ({ projects, threads }: FakeComputer): object => ({
  schemaVersion: 2,
  projects: projects.map(({ id, folder, remote }) => ({
    id,
    workspaceRoot: folder,
    repositoryIdentity: remote === undefined ? null : { canonicalKey: remote },
  })),
  threads: threads.map(({ id, project, status, branch, folder, openedAt }) => ({
    id,
    projectId: project,
    status,
    branch,
    worktreePath: folder ?? null,
    opens: openedAt === undefined ? null : { openedAt, score: 1, picks: [] },
  })),
});
