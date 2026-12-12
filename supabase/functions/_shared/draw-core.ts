/**
 * Núcleo del sorteo de Amigo Secreto Familiar.
 *
 * - Función PURA: no depende de Deno, Angular ni de la base de datos.
 *   Se ejecuta en el servidor (Edge Function run-draw) y también en las pruebas automáticas.
 * - Modelo: emparejamiento perfecto en un grafo bipartito (regaladores -> destinatarios).
 *   Cada regalador tiene exactamente un destinatario y cada destinatario exactamente un regalador.
 *   El algoritmo de aumento de caminos (Kuhn) es completo: si existe una solución válida la
 *   encuentra; si no existe, lo informa. Nunca devuelve una asignación parcial.
 * - Prioridad: primero se buscan emparejamientos entre ramas distintas; las ramas repetidas
 *   solo se usan cuando no hay otra opción. Se prueban varias permutaciones aleatorias y se
 *   conserva la que tiene más asignaciones entre ramas diferentes.
 */

export interface DrawParticipant {
  id: string;
  branchId: string;
}

export interface ForbiddenPair {
  giverId: string;
  receiverId: string;
  /** true: el par queda prohibido en ambos sentidos. false: solo giverId -> receiverId. */
  bidirectional: boolean;
}

export interface DrawAssignment {
  giverId: string;
  receiverId: string;
}

export interface DrawInput {
  participants: DrawParticipant[];
  forbidden?: ForbiddenPair[];
  prioritizeDifferentBranches?: boolean;
  /** Número de permutaciones aleatorias a evaluar. Por defecto 200. */
  attempts?: number;
  /** Generador de números aleatorios en [0, 1). Inyectable para pruebas reproducibles. */
  random?: () => number;
}

export type DrawOutcome =
  | { ok: true; assignments: DrawAssignment[]; crossBranchCount: number; sameBranchCount: number; attempts: number }
  | { ok: false; reason: string; blockedParticipantIds: string[] };

const NO_VALID_COMBINATION =
  'No existe una combinación válida con las restricciones configuradas. ' +
  'El administrador debe revisar las restricciones y relaciones familiares.';

function pairKey(giverId: string, receiverId: string): string {
  return `${giverId}|${receiverId}`;
}

/** Conjunto de pares prohibidos (giver|receiver) con las dos direcciones cuando corresponde. */
export function buildForbiddenSet(forbidden: ForbiddenPair[]): Set<string> {
  const set = new Set<string>();
  for (const f of forbidden) {
    if (f.giverId === f.receiverId) continue;
    set.add(pairKey(f.giverId, f.receiverId));
    if (f.bidirectional) set.add(pairKey(f.receiverId, f.giverId));
  }
  return set;
}

function shuffleInPlace<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Calcula un sorteo válido o informa que no existe.
 */
export function drawAssignments(input: DrawInput): DrawOutcome {
  const participants = input.participants;
  const n = participants.length;

  if (n < 2) {
    return { ok: false, reason: 'Se necesitan al menos 2 participantes aprobados.', blockedParticipantIds: [] };
  }

  const ids = participants.map((p) => p.id);
  if (new Set(ids).size !== n) {
    return { ok: false, reason: 'Hay participantes duplicados en la lista del sorteo.', blockedParticipantIds: [] };
  }

  const random = input.random ?? Math.random;
  const attempts = Math.max(1, input.attempts ?? 200);
  const prioritize = input.prioritizeDifferentBranches !== false;
  const forbiddenSet = buildForbiddenSet(input.forbidden ?? []);

  // Matriz de posibilidades: allowed[i][j] = i puede regalar a j.
  const allowed: boolean[][] = [];
  for (let i = 0; i < n; i++) {
    allowed.push([]);
    for (let j = 0; j < n; j++) {
      allowed[i][j] = i !== j && !forbiddenSet.has(pairKey(ids[i], ids[j]));
    }
  }

  // Comprobación rápida: un regalador sin opciones o un destinatario sin regaladores hace imposible el sorteo.
  const blocked = new Set<string>();
  for (let i = 0; i < n; i++) {
    if (!allowed[i].some(Boolean)) blocked.add(ids[i]);
  }
  for (let j = 0; j < n; j++) {
    let hasGiver = false;
    for (let i = 0; i < n; i++) if (allowed[i][j]) { hasGiver = true; break; }
    if (!hasGiver) blocked.add(ids[j]);
  }
  if (blocked.size > 0) {
    return { ok: false, reason: NO_VALID_COMBINATION, blockedParticipantIds: [...blocked] };
  }

  const crossOk = (i: number, j: number) => participants[i].branchId !== participants[j].branchId;

  let best: { match: number[]; cross: number; attempt: number } | null = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const givers = shuffleInPlace([...Array(n).keys()], random);
    const receivers = shuffleInPlace([...Array(n).keys()], random);
    const matchOfReceiver = new Array<number>(n).fill(-1); // receptor j -> regalador i
    const matchOfGiver = new Array<number>(n).fill(-1); // regalador i -> receptor j

    // Búsqueda de un camino aumentante desde el regalador u (algoritmo de Kuhn).
    const augment = (u: number, edgeOk: (a: number, b: number) => boolean, visited: boolean[]): boolean => {
      for (const v of receivers) {
        if (visited[v] || !edgeOk(u, v)) continue;
        visited[v] = true;
        const holder = matchOfReceiver[v];
        if (holder === -1 || augment(holder, edgeOk, visited)) {
          matchOfReceiver[v] = u;
          matchOfGiver[u] = v;
          return true;
        }
      }
      return false;
    };

    // Fase 1: maximizar asignaciones entre ramas distintas.
    if (prioritize) {
      const crossOnly = (a: number, b: number) => allowed[a][b] && crossOk(a, b);
      for (const u of givers) {
        if (matchOfGiver[u] === -1) augment(u, crossOnly, new Array<boolean>(n).fill(false));
      }
    }

    // Fase 2: completar con cualquier permitido. Los caminos aumentantes conservan los emparejamientos previos.
    const anyAllowed = (a: number, b: number) => allowed[a][b];
    for (const u of givers) {
      if (matchOfGiver[u] === -1) augment(u, anyAllowed, new Array<boolean>(n).fill(false));
    }

    if (matchOfGiver.every((v) => v !== -1)) {
      let cross = 0;
      for (let i = 0; i < n; i++) if (crossOk(i, matchOfGiver[i])) cross++;
      if (best === null || cross > best.cross) {
        best = { match: matchOfGiver.slice(), cross, attempt };
      }
      if (!prioritize || cross === n) break;
    }
  }

  if (best === null) {
    return { ok: false, reason: NO_VALID_COMBINATION, blockedParticipantIds: [] };
  }

  const assignments: DrawAssignment[] = best.match.map((j, i) => ({
    giverId: ids[i],
    receiverId: ids[j],
  }));

  return {
    ok: true,
    assignments,
    crossBranchCount: best.cross,
    sameBranchCount: n - best.cross,
    attempts: best.attempt,
  };
}

/**
 * Verifica de forma independiente una lista de asignaciones. Devuelve los incumplimientos (vacía = válida).
 */
export function validateAssignments(
  participants: DrawParticipant[],
  forbidden: ForbiddenPair[],
  assignments: DrawAssignment[],
): string[] {
  const errors: string[] = [];
  const ids = new Set(participants.map((p) => p.id));
  const n = participants.length;

  if (assignments.length !== n) {
    errors.push(`Se esperaban ${n} asignaciones y hay ${assignments.length}.`);
  }

  const givers = new Set<string>();
  const receivers = new Set<string>();
  const forbiddenSet = buildForbiddenSet(forbidden);

  for (const a of assignments) {
    if (!ids.has(a.giverId) || !ids.has(a.receiverId)) {
      errors.push('Hay una asignación con un participante desconocido.');
      continue;
    }
    if (a.giverId === a.receiverId) errors.push(`Autoasignación detectada: ${a.giverId}.`);
    if (givers.has(a.giverId)) errors.push(`El regalador ${a.giverId} aparece más de una vez.`);
    if (receivers.has(a.receiverId)) errors.push(`El destinatario ${a.receiverId} aparece más de una vez.`);
    givers.add(a.giverId);
    receivers.add(a.receiverId);
    if (forbiddenSet.has(pairKey(a.giverId, a.receiverId))) {
      errors.push(`Se incumple una restricción: ${a.giverId} -> ${a.receiverId}.`);
    }
  }

  if (givers.size !== n) errors.push('No todos los participantes tienen un destinatario.');
  if (receivers.size !== n) errors.push('No todos los participantes reciben exactamente un regalo.');

  return errors;
}

/** Generador criptográfico en [0, 1). Úsalo en el servidor. */
export function createSecureRandom(): () => number {
  const buffer = new Uint32Array(1);
  return () => {
    globalThis.crypto.getRandomValues(buffer);
    return buffer[0] / 0x100000000;
  };
}
