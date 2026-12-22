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
export const fold = (s) =>
  s
    .toLowerCase()
    .replace(/[а-яё]/g, (ch) => letters.get(ch))
    .replace(/x/g, 'ks')
    .replace(/kh/g, 'h')
    .replace(/w/g, 'v')
    .replace(/j/g, 'i')
    .replace(/[iy]+/g, 'i')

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
  const swapped =
    term.length >= 3 &&
    [...term].every((ch) => keys.has(ch)) &&
    fold([...term].map((ch) => keys.get(ch)).join(''))
  return ({ word, folded }) => {
    if (word === term) return 0
    if (word.includes(term)) return 1
    if (folded.includes(key)) return 2
    if (nicknames.some((group) => group.has(folded))) return 3
    if (swapped && folded.startsWith(swapped)) return 4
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
  }))

// Returns matching contacts ranked: exact, substring, transliteration,
// other fields, nickname, keyboard layout. Ties keep the input order.
export function searchContacts(contacts, query) {
  const q = query.trim().toLowerCase().normalize()
  if (!q) return contacts
  const terms = /\p{L}/u.test(q) ? q.split(/\s+/).map(termMatcher) : []
  const number = digits(q)
  const text = (v) => (v || '').toLowerCase().normalize().includes(q)
  function rank(c) {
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
      Object.keys(lists).some((f) => c[f].some(({ value }) => text(value))) ||
      (number && c.phones.some(({ value }) => digits(value).includes(number)))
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
