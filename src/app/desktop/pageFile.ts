import { join, sep } from 'node:path';

export const pageScheme = 'lagotto';
export const pageUrl = pageScheme + '://app/?desktop';

/** The built file that an address of the page stands for, or nothing outside its folder. */
export const pageFile = (address: string, folder: string): string | undefined => {
  const { host, pathname } = new URL(address);

  if (host !== 'app') {
    return undefined;
  }

  try {
    const name = pathname === '/' ? 'index.html' : decodeURIComponent(pathname);
    const file = join(folder, name);

    return file.startsWith(folder + sep) && !file.includes('\0') ? file : undefined;
  } catch {
    return undefined;
  }
};
