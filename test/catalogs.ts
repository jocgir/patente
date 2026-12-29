// The UI catalogs, all languages at once, for the tests (the page itself loads only the language it shows).
import en from '../locales/ui/en.json' with { type: 'json' };
import fr from '../locales/ui/fr.json' with { type: 'json' };

export type UiKey = keyof typeof fr;
export const UI_CATALOGS: { fr: Record<UiKey, string>; en: Record<UiKey, string> } = { fr, en };
