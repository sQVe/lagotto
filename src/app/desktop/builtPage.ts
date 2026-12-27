import { pathToFileURL } from 'node:url';

import { net, protocol } from 'electron';

import { pageFile, pageScheme } from './pageFile.ts';

const notFound = 404;

/** Gives the page what one from a server has. Electron only allows this before it is ready. */
export const allowBuiltPage = (): void => {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: pageScheme,
      privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
    },
  ]);
};

export const serveBuiltPage = (folder: string): void => {
  protocol.handle(pageScheme, ({ url }) => {
    const file = pageFile(url, folder);

    return file === undefined
      ? new Response(null, { status: notFound })
      : net.fetch(pathToFileURL(file).href);
  });
};
