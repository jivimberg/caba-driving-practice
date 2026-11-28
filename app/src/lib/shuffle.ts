// Display-only option shuffling. Content files keep their order and grading always uses
// the original option index; an order maps display position -> original option index.
import type { BankQuestion } from './bank-types';

export type OptionOrder = number[];
export type FixedOrderReason = 'true-false' | 'positional' | 'image-options';

type Shuffleable = Pick<BankQuestion, 'question' | 'options' | 'optionImages'> & { explanation?: string };

const ci = (word: string) => `[${word[0]!.toUpperCase()}${word[0]}]${word.slice(1)}`;
const NOUNS = ['opci[oó]n(?:es)?', 'respuestas?', 'alternativas?', 'incisos?', 'im[aá]gen(?:es)?', 'fotos?', 'figuras?', 'dibujos?', 'veh[ií]culos?', 'se[ñn]al(?:es)?', 'carril(?:es)?', 'elementos?']
  .map(ci)
  .join('|');
const OPTION_NOUNS = ['opci[oó]n(?:es)?', 'respuestas?', 'alternativas?', 'incisos?'].map(ci).join('|');
const ORDINAL = 'primer[ao]?|segund[ao]|tercer[ao]?|[uú]ltim[ao]|anterior(?:es)?|siguientes?';

/**
 * A capital single letter that does not start a sentence is a label ("Opción A.", "Los vehículos A y C",
 * "la B", "señalado como A"): mid-sentence the Spanish preposition is a lowercase "a".
 * Excludes acronyms ("ABC"), "°C" and "Av.".
 */
const LETTER_LABEL = /(?<![\p{L}\p{N}°'’/-])(?<!^[\s"“«¿¡(]*)(?<![.!?:;][\s"“«¿¡(]*)[A-F](?![\p{L}\p{N}°'’])/u;

/** Option text that points at another option or at a lettered label. Kept broad: a false positive only skips shuffling. */
const OPTION_PATTERNS: RegExp[] = [
  // "Ninguna de las anteriores", "Todas las anteriores", "la anterior"
  /(?<![\p{L}])anteriores?(?![\p{L}])/iu,
  LETTER_LABEL,
  // "Opción 1", "imagen 2"
  new RegExp(`(?<![\\p{L}])(?:${NOUNS})\\s+[1-5](?![\\p{N}])`, 'u'),
  // "a)", "(b)"
  /(?:^|\s|\()[A-Fa-f]\)/u,
  // "Ambas respuestas", "ambos son correctos", "Todas son correctas", "ninguna es correcta", "las dos son válidas"
  /(?<![\p{L}])(?:ambas|ambos|todas|todos|ninguna|ninguno|las dos|los dos)(?![\p{L}])[^.;:]{0,25}(?<![\p{L}])(?:correct|incorrect|v[aá]lid|verdader|fals|opciones|respuestas|alternativas)/iu,
  // "la primera opción", "la opción anterior"
  new RegExp(`(?<![\\p{L}])(?:${ORDINAL})\\s+(?:opci[oó]n|respuesta|alternativa)|(?:opci[oó]n|respuesta|alternativa)\\s+(?:${ORDINAL})(?![\\p{L}])`, 'iu'),
];

/** In the question stem and the explanation only explicit option references count ("la noche anterior", "el vehículo A" are not). */
const QUESTION_PATTERNS: RegExp[] = [
  new RegExp(`(?<![\\p{L}])(?:${OPTION_NOUNS})\\s+[A-F1-5](?![\\p{L}\\p{N}])`, 'u'),
  /(?<![\p{L}])(?:primer[ao]?|segund[ao]|tercer[ao]?|[uú]ltim[ao])\s+(?:opci[oó]n|respuesta|alternativa)/iu,
];

const bare = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

export function fixedOrderReason(q: Shuffleable): FixedOrderReason | null {
  if (q.options.length === 2 && new Set(q.options.map(bare)).size === 2 && q.options.every((o) => ['verdadero', 'falso'].includes(bare(o)))) {
    return 'true-false';
  }
  if (q.options.some((o, i) => !o.trim() && q.optionImages?.[i])) return 'image-options';
  const stems = [q.question, q.explanation ?? ''];
  if (q.options.some((o) => OPTION_PATTERNS.some((re) => re.test(o))) || stems.some((t) => QUESTION_PATTERNS.some((re) => re.test(t)))) return 'positional';
  return null;
}

export const canShuffle = (q: Shuffleable): boolean => q.options.length > 1 && fixedOrderReason(q) === null;

export const identityOrder = (n: number): OptionOrder => Array.from({ length: n }, (_, i) => i);

/** A fresh display order for one presentation of the question. */
export function displayOrder(q: Shuffleable, rng: () => number): OptionOrder {
  const order = identityOrder(q.options.length);
  if (!canShuffle(q)) return order;
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** Uses a stored order only if it still fits the question (the bank may have changed since). */
export function resolveOrder(q: Shuffleable, stored: unknown): OptionOrder {
  const n = q.options.length;
  if (
    canShuffle(q) &&
    Array.isArray(stored) &&
    stored.length === n &&
    stored.every((i) => Number.isInteger(i) && i >= 0 && i < n) &&
    new Set(stored).size === n
  ) {
    return stored as OptionOrder;
  }
  return identityOrder(n);
}
