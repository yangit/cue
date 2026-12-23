import { digits, fields, lists } from './contacts.js'

// Fold Cyrillic to Latin, then collapse common spelling variants:
// Алексей/Alexey/Aleksei, Дмитрий/Dmitry, Беня/Benia all compare equal.
const russian = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'
const latin =
  'a b v g d e e zh z i y k l m n o p r s t u f kh ts ch sh shch - y - e yu ya'.split(
    ' ',
  )
const letters = new Map(
  [...russian].map((ch, i) => [ch, latin[i] === '-' ? '' : latin[i]]),
)
// Letter-for-letter romanization, used for keyboard layout candidates.
const roman = (s) => s.toLowerCase().replace(/[а-яё]/g, (ch) => letters.get(ch))
export const fold = (s) =>
  roman(s)
    .replace(/x/g, 'ks')
    .replace(/kh/g, 'h')
    .replace(/w/g, 'v')
    .replace(/j/g, 'i')
    // Pairs only (Dmitriy/Dmitry); longer runs like ыыыы must not shrink to one i.
    .replace(/[iy]{1,2}/g, 'i')

// The same physical key on a QWERTY/ЙЦУКЕН keyboard: Иут → ben, Ghbdtn → привет.
const keys = new Map()
const englishKeys = "`qwertyuiop[]asdfghjkl;'zxcvbnm,."
const russianKeys = 'ёйцукенгшщзхъфывапролджэячсмитьбю'
for (let i = 0; i < englishKeys.length; i++) {
  keys.set(englishKeys[i], russianKeys[i])
  keys.set(russianKeys[i], englishKeys[i])
}

// Nickname groups match whole words, so Ben finds Беня but not Bentley's nicknames.
const families = [
  'ben benya benjamin вениамин бенджамин веня',
  'alex алекс александр alexander саша шура',
  'alexey алексей леша лёша',
  'mike майк миша михаил michael',
  'kate кейт катя екатерина katherine catherine',
  'дмитрий dmitry дима',
  'наташа наталья natalia natalie',
  'сергей серёжа сережа',
  'андрей andrew андрюша',
  'максим maxim макс max',
  'иван ваня ivan john джон',
  'владимир володя вова',
  'николай коля nicholas nick ник',
  'мария маша maria mary мэри',
  'анна аня ann annie',
  'елена лена yelena helen',
  'ольга оля olga',
  'татьяна таня',
  'евгений евгения женя',
  'юлия юля julia',
  'павел паша paul пол',
  'пётр петр петя peter питер',
  'яков яша jacob jake',
  'анастасия настя anastasia',
  'константин костя konstantin',
].map((group) => new Set(group.split(' ').map(fold)))

function termMatcher(term) {
  const key = fold(term)
  const nicknames = families.filter(
    (group) =>
      group.has(key) ||
      (key.length >= 3 && [...group].some((s) => s.startsWith(key))),
  )
  // No spelling folding here: ыыыыыыы must stay yyyyyyy, not collapse to i.
  const swapped =
    term.length >= 3 &&
    [...term].every((ch) => keys.has(ch)) &&
    roman([...term].map((ch) => keys.get(ch)).join(''))
  return ({ word, folded, romanized }) => {
    if (word === term) return 0
    if (word.includes(term)) return 1
    if (folded.includes(key)) return 2
    if (nicknames.some((group) => group.has(folded))) return 3
    if (swapped?.length >= 3 && romanized.startsWith(swapped)) return 4
    return Infinity
  }
}

const words = (text) =>
  (
    text
      .toLowerCase()
      .normalize()
      .match(/\p{L}+/gu) || []
  ).map((word) => ({
    word,
    folded: fold(word),
    romanized: roman(word),
  }))

// Formatting ignored inside numbers: spaces, dashes, dots, parentheses and +.
const separators = /[\s\-.()+‐-―−]/g
const numeric = /^[\d\s\-.()+‐-―−]*\d[\d\s\-.()+‐-―−]*$/

// A number query matches a contiguous run of digits in phones, then notes,
// ignoring formatting: 090 finds +7(909)001-09-22 but not +7 914 009122.
function numberRank(c, number) {
  if (c.phones.some(({ value }) => digits(value).includes(number))) return 1
  if ((c.notes || '').replace(separators, '').includes(number)) return 2
  return Infinity
}

// Returns matching contacts ranked: exact, substring, transliteration,
// other fields, nickname, keyboard layout. Ties keep the input order.
export function searchContacts(contacts, query) {
  const q = query.trim().toLowerCase().normalize()
  if (!q) return contacts
  const number = numeric.test(q) && digits(q)
  const terms = /\p{L}/u.test(q) ? q.split(/\s+/).map(termMatcher) : []
  const text = (v) => (v || '').toLowerCase().normalize().includes(q)
  function rank(c) {
    if (number) return numberRank(c, number)
    const name = c.name.toLowerCase().normalize()
    if (name === q) return 0
    let score = Infinity
    if (terms.length) {
      const tokens = words(`${c.name} ${c.aliases || ''}`)
      score =
        Math.max(...terms.map((match) => Math.min(...tokens.map(match)))) + 1
      if (score <= 3) return score
    }
    if (
      Object.keys(fields).some((f) => text(c[f])) ||
      (c.telegram && text('@' + c.telegram)) ||
      Object.keys(lists).some((f) => c[f].some(({ value }) => text(value)))
    )
      return 3
    return score
  }
  return contacts
    .map((contact) => ({ contact, score: rank(contact) }))
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => a.score - b.score)
    .map(({ contact }) => contact)
}
