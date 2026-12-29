// A day in words, the same on the page and in the notifications. French says « 1er janvier », which Intl does not.
import { formatDate, langOf, type LangChoice } from 'descaps-common/i18n';

export function dayWords(lang: LangChoice, day: string, options: Intl.DateTimeFormatOptions = { month: 'long' }): string {
  const text = formatDate(lang, new Date(day + 'T12:00:00Z'), { day: 'numeric', timeZone: 'UTC', ...options });
  return langOf(lang) === 'fr' ? text.replace(/^1(?=\s)/, '1er') : text;
}
