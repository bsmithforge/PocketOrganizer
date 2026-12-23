// How a type is named inside a sentence of the interface.

/** Languages that write every noun with a capital, even inside a sentence. */
const capitalNouns = ['de', 'lb']

/**
 * The name of a type as a word inside a sentence: "song" rather than "Song". A name that isn't one capital and then
 * small letters, such as "DVD" or "iPhone app", stays as it is, and so does any name in a language that wants it.
 */
export function inSentence(name: string, language: string) {
  if (capitalNouns.includes(language.split('-')[0]!) || !/^\p{Lu}\p{Ll}/u.test(name)) return name
  return name.charAt(0).toLocaleLowerCase(language) + name.slice(1)
}
