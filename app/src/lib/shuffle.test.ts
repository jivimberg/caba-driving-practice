import { describe, expect, it } from 'vitest';
import { canShuffle, displayOrder, fixedOrderReason, identityOrder, resolveOrder } from './shuffle';

const q = (options: string[], question = '¿Qué corresponde?', optionImages: (string | null)[] | null = null) => ({ question, options, optionImages });

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('fixedOrderReason', () => {
  it('keeps Verdadero/Falso in place', () => {
    expect(fixedOrderReason(q(['Verdadero.', 'Falso.']))).toBe('true-false');
    expect(fixedOrderReason(q(['Verdadero', 'Falso']))).toBe('true-false');
  });

  it.each([
    ['Ninguna de las anteriores.'],
    ['Todas las anteriores son correctas.'],
    ['Ambas respuestas, A y B, son correctas.'],
    ['Ambas respuestas, la A y la B, son incorrectas.'],
    ['Ambas opciones presentan el mismo riesgo por igual.'],
    ['Opción A.'],
    ['La opción A, ya que al tener ropa clara es más visible.'],
    ['Las opciones A, B y C.'],
    ['Los vehículos B y C.'],
    ['El vehículo A.'],
    ['Imagen B.'],
    ['La señal C.'],
    ['Sólo el carril señalado como F.'],
    ['Los elementos A, D y E.'],
    ['La primera opción es correcta.'],
    ['Todas son correctas.'],
    ['Opción 2.'],
    ['a) y c)'],
  ])('keeps options that point at other options or labels in place: %s', (text) => {
    expect(fixedOrderReason(q(['Uno.', 'Otro.', text]))).toBe('positional');
  });

  it('keeps the order when the question stem names an option', () => {
    expect(fixedOrderReason(q(['Sí.', 'No.', 'Depende.'], '¿Es correcta la opción B?'))).toBe('positional');
  });

  it('keeps the order when the explanation names an option', () => {
    const base = q(['Al área sin visión.', 'Al espejo.', 'A la luneta.']);
    expect(fixedOrderReason({ ...base, explanation: 'El punto ciego es el área sin visión, que coincide con la opción A.' })).toBe('positional');
    expect(fixedOrderReason({ ...base, explanation: 'El vehículo A tiene prioridad por venir de la derecha.' })).toBeNull();
  });

  it('keeps image-only options in place', () => {
    expect(fixedOrderReason(q(['', '', 'Ninguna'], '¿Cuál?', ['a.png', 'b.png', null]))).toBe('image-options');
  });

  it.each([
    [['Al estado del pavimento.', 'A las condiciones del automóvil.', 'A 3 segundos.']],
    [['Conducir con ambas manos en el volante.', 'Junto a ambas aceras.', 'Hacia ambos lados.']],
    [['Ninguna otra: sólo se aplica una multa.', 'En ninguna: sólo de noche.', 'Nadie: está prohibido.']],
    [['Detener el vehículo a un costado.', 'Obliga al conductor a frenar.', 'Sí. A partir de los 12 años.']],
    [['A una temperatura superior a 25 °C.', 'Uno del tipo ABC.', 'Por la Av. 9 de Julio.']],
    [['Aquaplaning.', 'Off tracking.']],
  ])('shuffles ordinary options: %j', (options) => {
    expect(fixedOrderReason(q(options, '¿A qué se denomina, la noche anterior, lo que hace el vehículo A?'))).toBeNull();
  });
});

describe('displayOrder', () => {
  it('returns the identity for fixed-order questions', () => {
    expect(displayOrder(q(['Verdadero.', 'Falso.']), () => 0)).toEqual([0, 1]);
    expect(displayOrder(q(['x', 'y', 'Ninguna de las anteriores.']), () => 0)).toEqual([0, 1, 2]);
  });

  it('produces every permutation with even frequency', () => {
    const rng = seeded(7);
    const shuffled = q(['40 km/h', '60 km/h', '80 km/h']);
    const counts = new Map<string, number>();
    const correctAt = [0, 0, 0];
    for (let i = 0; i < 6000; i++) {
      const order = displayOrder(shuffled, rng);
      expect([...order].sort()).toEqual([0, 1, 2]);
      counts.set(order.join(), (counts.get(order.join()) ?? 0) + 1);
      correctAt[order.indexOf(0)]!++;
    }
    expect(counts.size).toBe(6);
    for (const n of counts.values()) expect(n).toBeGreaterThan(850);
    for (const n of correctAt) expect(n).toBeGreaterThan(1850);
  });
});

describe('resolveOrder', () => {
  const shuffled = q(['40 km/h', '60 km/h', '80 km/h']);
  it('keeps a valid stored order', () => {
    expect(resolveOrder(shuffled, [2, 0, 1])).toEqual([2, 0, 1]);
  });
  it('falls back to the identity when the stored order no longer fits', () => {
    expect(resolveOrder(shuffled, [1, 0])).toEqual(identityOrder(3));
    expect(resolveOrder(shuffled, [0, 0, 1])).toEqual(identityOrder(3));
    expect(resolveOrder(shuffled, undefined)).toEqual(identityOrder(3));
    expect(resolveOrder(q(['x', 'y', 'Ninguna de las anteriores.']), [2, 1, 0])).toEqual([0, 1, 2]);
  });
  it('agrees with canShuffle', () => {
    expect(canShuffle(shuffled)).toBe(true);
    expect(canShuffle(q(['Verdadero.', 'Falso.']))).toBe(false);
  });
});
