// Navigation by the address's hash (main.ts reads it), and what a tap does: every control names its action in data-act, and
// every form in data-form, so a part of the page can be drawn again without binding anything.
let router: () => void | Promise<void> = () => {};
export const setRouter = (fn: () => void | Promise<void>): void => {
  router = fn;
};
/** Draws the current hash again (after a change of language, say); a view that waits gives its promise. */
export const redraw = (): void | Promise<void> => router();
/** Goes to a hash, and draws it again if it is already the current one (home included: its hash is '' or '#'). */
export const go = (h: string): void => {
  if (location.hash.replace(/^#/, '') === h) void router();
  else location.hash = h;
};

export type Data = DOMStringMap;
type Act = (d: Data, el: HTMLElement) => void | Promise<void>;
type Submit = (f: FormData, form: HTMLFormElement) => void | Promise<void>;
export const acts: Record<string, Act> = {};
export const forms: Record<string, Submit> = {};
