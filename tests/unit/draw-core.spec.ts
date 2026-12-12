// Pruebas automatizadas del algoritmo de sorteo (función pura, sin base de datos).
import { describe, it, expect } from 'vitest';
import {
  drawAssignments,
  validateAssignments,
  createSecureRandom,
  type DrawParticipant,
  type ForbiddenPair,
} from '../../supabase/functions/_shared/draw-core.ts';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Genera participantes repartidos en ramas: { id: 'p0', branchId: 'b0' }, ... */
function people(branchSizes: number[]): DrawParticipant[] {
  const list: DrawParticipant[] = [];
  branchSizes.forEach((size, branch) => {
    for (let k = 0; k < size; k++) {
      list.push({ id: `p${list.length}`, branchId: `b${branch}` });
    }
  });
  return list;
}

const pair = (a: string, b: string, bidirectional = true): ForbiddenPair => ({
  giverId: a,
  receiverId: b,
  bidirectional,
});

describe('Sorteo: reglas obligatorias', () => {
  it('sin restricciones, cada participante da y recibe exactamente un regalo y nadie se regala a sí mismo', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const participants = people([3, 2, 4, 1, 2]);
      const outcome = drawAssignments({ participants, random: seeded(seed) });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      expect(validateAssignments(participants, [], outcome.assignments)).toEqual([]);
      expect(outcome.assignments.every((a) => a.giverId !== a.receiverId)).toBe(true);
    }
  });

  it('respeta restricciones bidireccionales en ambos sentidos', () => {
    const participants = people([2, 2, 2, 2]);
    const forbidden = [pair('p0', 'p1'), pair('p2', 'p3')];
    for (let seed = 1; seed <= 200; seed++) {
      const outcome = drawAssignments({ participants, forbidden, random: seeded(seed) });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      const pairs = new Set(outcome.assignments.map((a) => `${a.giverId}>${a.receiverId}`));
      expect(pairs.has('p0>p1') || pairs.has('p1>p0')).toBe(false);
      expect(pairs.has('p1>p0') || pairs.has('p0>p1')).toBe(false);
      expect(validateAssignments(participants, forbidden, outcome.assignments)).toEqual([]);
    }
  });

  it('una restricción dirigida solo bloquea el sentido configurado', () => {
    // Con 2 personas: p0 no puede regalar a p1, pero p1 sí puede regalar a p0.
    // Como cada uno debe regalar a alguien, no hay solución: debe informarse.
    const two = people([1, 1]);
    const impossible = drawAssignments({ participants: two, forbidden: [pair('p0', 'p1', false)] });
    expect(impossible.ok).toBe(false);

    // Con 3 personas sí existe una solución válida que respeta la dirección prohibida.
    const three = people([1, 1, 1]);
    for (let seed = 1; seed <= 50; seed++) {
      const outcome = drawAssignments({ participants: three, forbidden: [pair('p0', 'p1', false)], random: seeded(seed) });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      expect(outcome.assignments.some((a) => a.giverId === 'p0' && a.receiverId === 'p1')).toBe(false);
      expect(validateAssignments(three, [pair('p0', 'p1', false)], outcome.assignments)).toEqual([]);
    }
  });

  it('nunca devuelve un sorteo parcial: si no hay combinación válida, lo informa y no asigna nada', () => {
    const participants = people([1, 1, 1]);
    // Todos prohibidos entre sí: no existe ninguna permutación válida.
    const forbidden = [pair('p0', 'p1'), pair('p1', 'p2'), pair('p0', 'p2')];
    const outcome = drawAssignments({ participants, forbidden });
    expect(outcome.ok).toBe(false);
    expect(outcome).not.toHaveProperty('assignments');
    if (!outcome.ok) {
      expect(outcome.reason).toMatch(/revisar las restricciones/);
      expect(outcome.blockedParticipantIds.length).toBeGreaterThan(0);
    }
  });

  it('con menos de dos participantes no hay sorteo posible', () => {
    const outcome = drawAssignments({ participants: people([1]) });
    expect(outcome.ok).toBe(false);
  });

  it('rechaza listas con participantes duplicados', () => {
    const outcome = drawAssignments({
      participants: [{ id: 'x', branchId: 'a' }, { id: 'x', branchId: 'b' }],
    });
    expect(outcome.ok).toBe(false);
  });
});

describe('Sorteo: prioridad entre ramas familiares', () => {
  it('con dos ramas de igual tamaño, todas las asignaciones cruzan ramas cuando es posible', () => {
    const participants = people([4, 4]);
    for (let seed = 1; seed <= 100; seed++) {
      const outcome = drawAssignments({ participants, prioritizeDifferentBranches: true, random: seeded(seed) });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      expect(outcome.crossBranchCount).toBe(8);
      expect(outcome.sameBranchCount).toBe(0);
    }
  });

  it('las ramas repetidas solo aparecen cuando no hay alternativa', () => {
    // Una rama de 5 personas: es imposible evitar repetir rama en todas las asignaciones,
    // pero el algoritmo debe maximizar los cruces posibles.
    const participants = people([5, 1]);
    const outcome = drawAssignments({ participants, prioritizeDifferentBranches: true, random: seeded(7) });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.crossBranchCount).toBe(2);
    expect(validateAssignments(participants, [], outcome.assignments)).toEqual([]);
  });

  it('sin prioridad sigue siendo válido', () => {
    const participants = people([3, 3, 2]);
    const outcome = drawAssignments({ participants, prioritizeDifferentBranches: false, random: seeded(3) });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(validateAssignments(participants, [], outcome.assignments)).toEqual([]);
  });
});

describe('Sorteo: escenario familiar completo', () => {
  it('11 ramas, varias relaciones de hermanos y cónyuges: siempre hay un resultado válido', () => {
    // 11 ramas con tamaños variados (40 personas en total).
    const participants = people([5, 4, 4, 3, 3, 4, 2, 3, 4, 3, 5]);
    const forbidden: ForbiddenPair[] = [];
    // Hermanos: pares dentro de la misma rama (restricción bidireccional).
    for (let i = 0; i + 1 < participants.length; i += 2) {
      if (participants[i].branchId === participants[i + 1].branchId) {
        forbidden.push(pair(participants[i].id, participants[i + 1].id));
      }
    }
    // Cónyuges entre ramas distintas.
    forbidden.push(pair(participants[0].id, participants[20].id));

    for (let seed = 1; seed <= 30; seed++) {
      const outcome = drawAssignments({ participants, forbidden, prioritizeDifferentBranches: true, random: seeded(seed), attempts: 300 });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      expect(validateAssignments(participants, forbidden, outcome.assignments)).toEqual([]);
      expect(outcome.assignments).toHaveLength(40);
      // Con tantas ramas debe quedar la mayoría de asignaciones entre ramas distintas.
      expect(outcome.crossBranchCount).toBeGreaterThan(30);
    }
  });

  it('una persona que no tiene ninguna opción bloquea el sorteo y se identifica', () => {
    const participants = people([2, 2]);
    // p0 no puede regalar a nadie: prohibido con todos.
    const forbidden = [pair('p0', 'p1', false), pair('p0', 'p2', false), pair('p0', 'p3', false)];
    const outcome = drawAssignments({ participants, forbidden });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.blockedParticipantIds).toContain('p0');
  });
});

describe('Validador independiente', () => {
  const participants = people([2, 2]);

  it('detecta autoasignaciones, destinatarios repetidos y restricciones incumplidas', () => {
    expect(validateAssignments(participants, [], [
      { giverId: 'p0', receiverId: 'p0' },
      { giverId: 'p1', receiverId: 'p2' },
      { giverId: 'p2', receiverId: 'p3' },
      { giverId: 'p3', receiverId: 'p1' },
    ]).some((e) => /Autoasignación/.test(e))).toBe(true);

    expect(validateAssignments(participants, [], [
      { giverId: 'p0', receiverId: 'p1' },
      { giverId: 'p1', receiverId: 'p1' },
      { giverId: 'p2', receiverId: 'p3' },
      { giverId: 'p3', receiverId: 'p1' },
    ]).some((e) => /aparece más de una vez|Autoasignación/.test(e))).toBe(true);

    expect(validateAssignments(participants, [pair('p0', 'p1')], [
      { giverId: 'p0', receiverId: 'p1' },
      { giverId: 'p1', receiverId: 'p0' },
      { giverId: 'p2', receiverId: 'p3' },
      { giverId: 'p3', receiverId: 'p2' },
    ]).some((e) => /restricción/.test(e))).toBe(true);
  });

  it('acepta una solución correcta sin errores', () => {
    expect(validateAssignments(participants, [], [
      { giverId: 'p0', receiverId: 'p2' },
      { giverId: 'p1', receiverId: 'p3' },
      { giverId: 'p2', receiverId: 'p1' },
      { giverId: 'p3', receiverId: 'p0' },
    ])).toEqual([]);
  });
});

describe('Generador aleatorio del servidor', () => {
  it('produce valores en [0, 1) y no siempre el mismo valor', () => {
    const random = createSecureRandom();
    const values = Array.from({ length: 50 }, () => random());
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set(values).size).toBeGreaterThan(1);
  });
});
