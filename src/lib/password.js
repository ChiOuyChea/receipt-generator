// Temporary passwords the owner reads out or sends to staff: no look-alike characters
// (0/O, 1/l/I), grouped for reading, e.g. "kq7m-3hxa-p9td".
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function generateTemporaryPassword(groups = 3, groupLength = 4) {
  const values = crypto.getRandomValues(new Uint32Array(groups * groupLength))
  const chars = Array.from(values, (value) => ALPHABET[value % ALPHABET.length])
  return Array.from({ length: groups }, (_, i) => chars.slice(i * groupLength, (i + 1) * groupLength).join('')).join('-')
}
