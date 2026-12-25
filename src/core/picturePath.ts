/** Whether a name is of a picture that the page can show. The bytes can still say otherwise. */
export const isPicturePath = (path: string): boolean =>
  /\.(?:png|jpe?g|gif|webp|avif|ico)$/iu.test(path);
