const COMBINING_MARKS_REGEX = /[\u0300-\u036f]/g;
const PUNCTUATION_AND_SYMBOLS_REGEX = /[.,;:!?/\\\-_()[\]{}"'&+]+/g;
const COLLAPSE_WHITESPACE_REGEX = /\s+/g;

const RAW_CORPORATE_SUFFIXES: readonly string[] = [
  // Multi-token (evaluados de mayor a menor longitud; incluye variantes con puntos parciales)
  's a p i de c v',
  's a p i de cv',
  'sapi de c v',
  'sapi de cv',
  's a b de c v',
  's a b de cv',
  'sab de c v',
  'sab de cv',
  's de r l de c v',
  's de r l de cv',
  's de rl de c v',
  's de rl de cv',
  's r l de c v',
  's r l de cv',
  'srl de c v',
  'srl de cv',
  's a de c v',
  's a de cv',
  'sa de c v',
  'sa de cv',
  's c de r l',
  's c de rl',
  'sc de r l',
  'sc de rl',
  'de c v',
  'de cv',
  's de r l',
  's de rl',
  's a p i',
  's a s',
  's a',
  's r l',
  's l',
  's c',
  'c v',
  'p l c',
  'l l c',
  'l l p',
  'b v',
  'n v',
  // Single-token
  'sa',
  'sapi',
  'sas',
  'srl',
  'sl',
  'sc',
  'cv',
  'ltda',
  'limitada',
  'inc',
  'incorporated',
  'llc',
  'llp',
  'corp',
  'corporation',
  'ltd',
  'limited',
  'co',
  'company',
  'plc',
  'gmbh',
  'ag',
  'bv',
  'nv',
  'pte',
  'pty',
];

const CORPORATE_SUFFIX_TOKENS: readonly (readonly string[])[] = RAW_CORPORATE_SUFFIXES.map((suffix) =>
  suffix.split(' '),
).sort((a, b) => b.length - a.length || b.join(' ').length - a.join(' ').length);

function endsWithTokens(
  tokens: readonly string[],
  suffixTokens: readonly string[],
): boolean {
  // Exige al menos 1 token restante no vacio tras remover el sufijo.
  if (tokens.length <= suffixTokens.length) {
    return false;
  }

  const offset = tokens.length - suffixTokens.length;
  for (let index = 0; index < suffixTokens.length; index += 1) {
    if (tokens[offset + index] !== suffixTokens[index]) {
      return false;
    }
  }

  return true;
}

/**
 * Normaliza un nombre de proveedor removiendo acentos, puntuacion y sufijos societarios al final.
 */
export function normalizeVendorName(rawName: string | null | undefined): string {
  if (typeof rawName !== 'string') {
    return '';
  }

  const cleaned = rawName
    .normalize('NFD')
    .replace(COMBINING_MARKS_REGEX, '')
    .toLowerCase()
    .replace(PUNCTUATION_AND_SYMBOLS_REGEX, ' ')
    .replace(COLLAPSE_WHITESPACE_REGEX, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  let tokens = cleaned.split(' ');
  let stripped = true;

  while (stripped) {
    stripped = false;
    for (const suffixTokens of CORPORATE_SUFFIX_TOKENS) {
      if (endsWithTokens(tokens, suffixTokens)) {
        tokens = tokens.slice(0, tokens.length - suffixTokens.length);
        stripped = true;
        break;
      }
    }
  }

  return tokens.join(' ');
}

/**
 * Determina si dos nombres de proveedor representan la misma razon social tras normalizacion.
 * Retorna `false` si cualquiera de los dos normaliza a cadena vacia.
 */
export function areVendorsEquivalent(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const normalizedA = normalizeVendorName(a);
  const normalizedB = normalizeVendorName(b);
  return normalizedA.length > 0 && normalizedA === normalizedB;
}
