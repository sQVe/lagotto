/** Keep in sync with commands.menu in src/ui/commands.ts. */
export const commandKeys = navigator.platform.startsWith('Mac') ? '⌘K' : 'Ctrl+K';

/** Keep in sync with commands.review and commands.putOff there too. */
export const moveKeys = { review: ['R'], putOff: ['L'] };
