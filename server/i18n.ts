// The server's sentences: refusals, from the JSON catalogs in locales/server/ (ICU MessageFormat), through
// descaps-common's i18n runtime. Code carries a key and params; French defines the keys and fills any gap; a
// language without a catalog yet reads English.
import { createI18n } from 'descaps-common/i18n';
import fr from '../locales/server/fr.json' with { type: 'json' };
import en from '../locales/server/en.json' with { type: 'json' };

export type MessageKey = keyof typeof fr;
export type { Params } from 'descaps-common/i18n';
export const CATALOGS = { fr, en };
/** The text of a key in a language: t(lang, key, params). */
export const { t } = createI18n<MessageKey>(CATALOGS);
