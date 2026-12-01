/** Matrícula verificada (#77). Las fotos viven en un bucket privado. */

import {
  ANTECEDENTES_IMAGE_FALLBACK_EDGE_PX,
  ANTECEDENTES_IMAGE_MAX_EDGE_PX,
  ANTECEDENTES_IMAGE_TARGET_BYTES,
  ANTECEDENTES_JPEG_QUALITIES,
  ANTECEDENTES_PDF_MAX_BYTES,
} from './antecedentesPenales';
import { foldAccents } from './normalizeSearch';

export const MATRICULA_BUCKET = 'matriculas';

/** Tope de cada foto ya comprimida. El bucket repite este límite. */
export const MATRICULA_PHOTO_MAX_BYTES = ANTECEDENTES_PDF_MAX_BYTES;

/** Mismo lado largo que el certificado y el resto de las fotos de documento. */
export const MATRICULA_IMAGE_MAX_EDGE_PX = ANTECEDENTES_IMAGE_MAX_EDGE_PX;

export const MATRICULA_IMAGE_FALLBACK_EDGE_PX = ANTECEDENTES_IMAGE_FALLBACK_EDGE_PX;

export const MATRICULA_IMAGE_TARGET_BYTES = ANTECEDENTES_IMAGE_TARGET_BYTES;

export const MATRICULA_JPEG_QUALITIES = ANTECEDENTES_JPEG_QUALITIES;

export const MATRICULA_MAX_PHOTOS = 3;

export const MATRICULA_NUMERO_MAX = 40;

export const MATRICULA_ENTIDAD_MAX = 80;

export const MATRICULA_SIGNED_URL_TTL_SEC = 600;

/**
 * Slugs del catálogo vivo. Electricista es `electricidad`;
 * fumigación es `control-plagas-fumigacion`.
 */
export const MATRICULA_TRADE_SLUGS = [
  'gasista',
  'electricidad',
  'plomeria',
  'control-plagas-fumigacion',
] as const;

/**
 * Nombres plegados, igual que `search_fold`: el catálogo dice «Gas» y «Electricidad»,
 * y el nombre viejo de la app era «Gasista».
 */
export const MATRICULA_TRADE_NAMES = [
  'gas',
  'gasista',
  'electricidad',
  'electricista',
  'plomeria',
  'plomero',
  'control de plagas y fumigacion',
  'fumigacion',
] as const;

const NUMERO_RE = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 ./-]{0,39}$/;

export type MatriculaStatus = 'pendiente' | 'aprobada' | 'rechazada';

export type MyMatricula = {
  status: MatriculaStatus;
  numero: string;
  entidad: string;
  motivo: string | null;
  fotos: number;
  updatedAt: string;
};

/** Códigos persistidos. No incluyen el legado `sin_vincular`. */
export const MATRICULA_OFICIO_CODIGOS = ['gas', 'electricidad', 'plomeria', 'fumigacion'] as const;

export type MatriculaOficioCodigo = (typeof MATRICULA_OFICIO_CODIGOS)[number];

export type MatriculaFotoStatus = 'pendiente' | 'aprobada' | 'rechazada';

export const MATRICULA_OFICIO_CATALOG: Record<
  MatriculaOficioCodigo,
  { titulo: string; descripcion: string }
> = {
  gas: { titulo: 'Gas', descripcion: 'Matrícula de gasista.' },
  electricidad: { titulo: 'Electricidad', descripcion: 'Matrícula de electricista.' },
  plomeria: { titulo: 'Plomería', descripcion: 'Matrícula de plomería.' },
  fumigacion: { titulo: 'Fumigación', descripcion: 'Matrícula de fumigación.' },
};

export const MATRICULA_DELETE_APPROVED_WARNING =
  'Si borrás esta foto aprobada y cargás otra, la vamos a tener que volver a revisar.';

/**
 * #219: con la matrícula de un oficio aprobada, número, entidad y fotos quedan bloqueados.
 * Se habilitan solo con el botón «Editar matrícula» (el cambio vuelve a revisión, ver #77).
 */
export const MATRICULA_EDITAR_AVISO =
  'Si cambiás el número, la entidad o las fotos, lo nuevo se vuelve a revisar. Lo que ya está aprobado se conserva hasta entonces.';

export function matriculaBloqueada(
  row: { status?: string | null } | null | undefined,
  editando: boolean,
): boolean {
  return row?.status === 'aprobada' && !editando;
}

export type MyMatriculaFoto = {
  id: string;
  status: MatriculaFotoStatus;
  motivo: string | null;
  storagePath: string;
  /** Versión de número/entidad con la que se cargó. Null si el payload no la trae: no cuenta para el sello. */
  identidadVersion: number | null;
};

export type MyMatriculaOficio = {
  oficio: MatriculaOficioCodigo;
  status: MatriculaStatus;
  numero: string;
  entidad: string;
  motivo: string | null;
  identidadVersion: number | null;
  verificada: boolean;
  fotos: MyMatriculaFoto[];
};

export type MyMatriculaLegado = {
  vinculo: 'sin_evidencia';
  status: MatriculaStatus;
  numero: string;
  entidad: string;
  motivo: string | null;
  identidadVersion: number | null;
  verificada: boolean;
  fotos: MyMatriculaFoto[];
};

export type MyMatriculasBundle = {
  oficios: MyMatriculaOficio[];
  legado: MyMatriculaLegado | null;
};

export type MatriculaTradeRef = {
  name?: string | null;
  rubroSlug?: string | null;
};

export function foldMatriculaTradeName(value: string): string {
  return foldAccents(value)
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** La carga es opcional y solo aparece en estos oficios. */
export function tradeRequiresMatricula(trade: MatriculaTradeRef): boolean {
  const slug = String(trade.rubroSlug ?? '').trim().toLowerCase();
  if ((MATRICULA_TRADE_SLUGS as readonly string[]).includes(slug)) return true;
  const name = foldMatriculaTradeName(String(trade.name ?? ''));
  return (MATRICULA_TRADE_NAMES as readonly string[]).includes(name);
}

export function profileOffersMatricula(trades: MatriculaTradeRef[]): boolean {
  return trades.some(tradeRequiresMatricula);
}

/** La tarjeta de carga solo si el oficio ya está guardado (la misma fuente que `jobs`). */
export const MATRICULA_SAVE_FIRST =
  'Guardá tus datos profesionales para cargar la matrícula';

export type MatriculaCardMode = 'ready' | 'save-first' | 'hidden';

/**
 * `saved` son los oficios ya persistidos del profesional.
 * Si el formulario tiene un oficio habilitado que todavía no se guardó, no se puede enviar.
 */
export function matriculaCardMode(
  saved: MatriculaTradeRef[],
  draft: MatriculaTradeRef[],
): MatriculaCardMode {
  if (profileOffersMatricula(saved)) return 'ready';
  if (profileOffersMatricula(draft)) return 'save-first';
  return 'hidden';
}

export function matriculaOficioCodigo(trade: MatriculaTradeRef): MatriculaOficioCodigo | null {
  const slug = String(trade.rubroSlug ?? '').trim().toLowerCase();
  if (slug === 'gasista') return 'gas';
  if (slug === 'electricidad') return 'electricidad';
  if (slug === 'plomeria') return 'plomeria';
  if (slug === 'control-plagas-fumigacion') return 'fumigacion';
  const name = foldMatriculaTradeName(String(trade.name ?? ''));
  if (name === 'gas' || name === 'gasista') return 'gas';
  if (name === 'electricidad' || name === 'electricista') return 'electricidad';
  if (name === 'plomeria' || name === 'plomero') return 'plomeria';
  if (name === 'control de plagas y fumigacion' || name === 'fumigacion') return 'fumigacion';
  return null;
}

/** Un código por oficio guardado, sin duplicar gas/gasista ni inventar uno que no esté. */
export function matriculaOficiosFromTrades(trades: MatriculaTradeRef[]): MatriculaOficioCodigo[] {
  const out: MatriculaOficioCodigo[] = [];
  for (const trade of trades) {
    const code = matriculaOficioCodigo(trade);
    if (code && !out.includes(code)) out.push(code);
  }
  return out;
}

/**
 * Sello del oficio: el admin aprobó la identidad actual y queda al menos una foto aprobada.
 * Un envío pendiente, aunque conserve fotos aprobadas de la identidad anterior, no se muestra.
 */
function versionEntera(value: unknown): number | null {
  const version = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(version) || version < 1) return null;
  return version;
}

export function oficioVerificado(input: {
  status: string | null | undefined;
  identidadVersion?: number | null;
  fotos: { status: string; identidadVersion?: number | null }[];
}): boolean {
  if (input.status !== 'aprobada') return false;
  const version = input.identidadVersion ?? null;
  return input.fotos.some((foto) => {
    if (foto.status !== 'aprobada') return false;
    const fotoVersion = foto.identidadVersion ?? null;
    if (version == null) return fotoVersion == null;
    return fotoVersion === version;
  });
}

export function identidadMatriculaDistinta(
  actual: { numero: string; entidad: string },
  siguiente: { numero: string; entidad: string },
): boolean {
  return (
    actual.numero.trim() !== siguiente.numero.trim() || actual.entidad.trim() !== siguiente.entidad.trim()
  );
}

export type OficioMatriculaState = {
  oficio: MatriculaOficioCodigo;
  status: MatriculaStatus;
  numero: string;
  entidad: string;
  identidadVersion: number;
  fotos: { id: string; status: MatriculaFotoStatus; identidadVersion: number }[];
};

export const MATRICULA_IDENTIDAD_SIN_LUGAR =
  'Para cambiar el número o entidad, eliminá una foto anterior para cargar la nueva.';

export const MATRICULA_RECHAZO_SIN_FOTO =
  'Para volver a enviar una matrícula rechazada tenés que sumar una foto nueva.';

export function problemaEnvioMatriculaOficio(input: {
  estado: { numero: string; entidad: string; status?: string; fotos?: unknown[] };
  numero: string;
  entidad: string;
  fotosNuevas: number;
}): string | null {
  const cambio = identidadMatriculaDistinta(input.estado, input);
  const guardadas = input.estado.fotos?.length ?? 0;
  const nuevas = Math.max(0, Math.floor(input.fotosNuevas));
  if (cambio && guardadas + Math.max(nuevas, 1) > MATRICULA_MAX_PHOTOS) {
    return MATRICULA_IDENTIDAD_SIN_LUGAR;
  }
  if (cambio && nuevas < 1) {
    return 'Para cambiar el número o la entidad tenés que sumar una foto nueva.';
  }
  if (input.estado.status === 'rechazada' && nuevas < 1) {
    return MATRICULA_RECHAZO_SIN_FOTO;
  }
  return null;
}

/**
 * Sumar fotos no cambia las ya guardadas ni su versión.
 * Cambiar número o entidad exige una foto nueva, sube la versión y deja el envío pendiente.
 * Las fotos viejas conservan versión y estado. El oficio de la fila no se mueve.
 */
export function aplicarEnvioMatriculaOficio(input: {
  estado: OficioMatriculaState;
  numero: string;
  entidad: string;
  fotosNuevas: number;
}): OficioMatriculaState {
  const problema = problemaEnvioMatriculaOficio(input);
  if (problema) throw new Error(problema);
  const cambio = identidadMatriculaDistinta(input.estado, input);
  const version = cambio ? input.estado.identidadVersion + 1 : input.estado.identidadVersion;
  const previas = input.estado.fotos.map((foto) => ({ ...foto }));
  const fotos = previas;
  const added = Math.max(0, Math.floor(input.fotosNuevas));
  for (let i = 0; i < added; i += 1) {
    fotos.push({ id: `nueva-${i + 1}`, status: 'pendiente', identidadVersion: version });
  }
  const status: MatriculaStatus =
    cambio || input.estado.status === 'rechazada' ? 'pendiente' : input.estado.status;
  return {
    oficio: input.estado.oficio,
    status,
    numero: input.numero.trim(),
    entidad: input.entidad.trim(),
    identidadVersion: version,
    fotos,
  };
}

export function quedaVerificadaAlBorrar(
  input: { status: string | null | undefined; fotos: { id: string; status: string }[] },
  fotoId: string,
): boolean {
  return oficioVerificado({
    status: input.status,
    fotos: input.fotos.filter((foto) => foto.id !== fotoId),
  });
}

/** Las fotos nuevas entran pendientes y no cambian el estado de las que ya estaban. */
export function fotosTrasAgregar<T extends { id: string; status: string }>(
  previas: T[],
  cantidadNueva: number,
): Array<T | { id: string; status: 'pendiente' }> {
  const next: Array<T | { id: string; status: 'pendiente' }> = previas.map((foto) => ({ ...foto }));
  const added = Math.max(0, Math.floor(cantidadNueva));
  for (let i = 0; i < added; i += 1) {
    next.push({ id: `nueva-${i + 1}`, status: 'pendiente' });
  }
  return next;
}

export function excedeTopeMatricula(guardadas: number, nuevas: number): boolean {
  const saved = Math.max(0, Math.floor(guardadas));
  const added = Math.max(0, Math.floor(nuevas));
  return saved + added > MATRICULA_MAX_PHOTOS;
}

export function matriculaRoom(guardadas: number, borradores: number): number {
  const saved = Math.max(0, Math.floor(Number(guardadas) || 0));
  const drafts = Math.max(0, Math.floor(Number(borradores) || 0));
  return Math.max(0, MATRICULA_MAX_PHOTOS - saved - drafts);
}

export function matriculaImageResize(
  width: number,
  height: number,
  maxEdge = MATRICULA_IMAGE_MAX_EDGE_PX,
): { width: number } | { height: number } | null {
  const w = Math.floor(Number(width));
  const h = Math.floor(Number(height));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return null;
  if (Math.max(w, h) <= maxEdge) return null;
  if (w >= h) return { width: maxEdge };
  return { height: maxEdge };
}

/** Nombre de objeto dentro de la carpeta del profesional. Solo jpg. */
export function matriculaObjectName(now = Date.now()): string {
  const stamp = String(Math.floor(now)).padStart(13, '0').slice(-13);
  const rand = Math.random().toString(36).slice(2, 10).padEnd(8, 'a').slice(0, 8);
  return `${stamp}-${rand}.jpg`;
}

export function matriculaDraftProblem(input: {
  numero: string;
  entidad: string;
  photos: number;
}): string | null {
  const numero = input.numero.trim();
  const entidad = input.entidad.trim();
  if (!numero) return 'Escribí el número de matrícula.';
  if (numero.length > MATRICULA_NUMERO_MAX || !NUMERO_RE.test(numero)) {
    return 'El número puede tener hasta 40 caracteres: letras, números y guiones.';
  }
  if (entidad.length < 2) return 'Escribí la entidad que la emitió.';
  if (entidad.length > MATRICULA_ENTIDAD_MAX) return 'La entidad puede tener hasta 80 caracteres.';
  if (/[\u0000-\u001F\u007F]/.test(entidad)) return 'La entidad tiene un carácter que no se puede guardar.';
  if (!Number.isFinite(input.photos) || input.photos < 1) return 'Sumá al menos una foto de la matrícula.';
  if (input.photos > MATRICULA_MAX_PHOTOS) return 'Podés cargar hasta 3 fotos.';
  return null;
}

export function parseMyMatricula(raw: unknown): MyMatricula | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const status = row.status;
  if (status !== 'pendiente' && status !== 'aprobada' && status !== 'rechazada') return null;
  const motivoRaw = typeof row.motivo === 'string' ? row.motivo.trim() : '';
  const fotos = Math.floor(Number(row.fotos));
  return {
    status,
    numero: typeof row.numero === 'string' ? row.numero.trim() : '',
    entidad: typeof row.entidad === 'string' ? row.entidad.trim() : '',
    motivo: status === 'rechazada' && motivoRaw ? motivoRaw : null,
    fotos: Number.isFinite(fotos) && fotos > 0 ? Math.min(MATRICULA_MAX_PHOTOS, fotos) : 0,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : '',
  };
}

export function matriculaUploadErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/could not find the function|schema cache|PGRST202|404/i.test(raw)) {
    return 'La carga de la matrícula todavía no está habilitada.';
  }
  return raw.trim() || 'No se pudo cargar la matrícula.';
}

function parseMatriculaFoto(raw: unknown): MyMatriculaFoto | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const storagePath = typeof row.storage_path === 'string' ? row.storage_path.trim() : '';
  const status = row.status;
  if (!id || !storagePath) return null;
  if (status !== 'pendiente' && status !== 'aprobada' && status !== 'rechazada') return null;
  const motivoRaw = typeof row.motivo === 'string' ? row.motivo.trim() : '';
  return {
    id,
    status,
    storagePath,
    motivo: status === 'rechazada' && motivoRaw ? motivoRaw : null,
    identidadVersion: versionEntera(row.identidad_version),
  };
}

function parseMatriculaStatus(raw: unknown): MatriculaStatus | null {
  return raw === 'pendiente' || raw === 'aprobada' || raw === 'rechazada' ? raw : null;
}

function parseOficioRow(raw: unknown): MyMatriculaOficio | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const oficio = row.oficio;
  if (
    oficio !== 'gas' &&
    oficio !== 'electricidad' &&
    oficio !== 'plomeria' &&
    oficio !== 'fumigacion'
  ) {
    return null;
  }
  const status = parseMatriculaStatus(row.status);
  if (!status) return null;
  const fotos = Array.isArray(row.fotos)
    ? row.fotos.map(parseMatriculaFoto).filter((foto): foto is MyMatriculaFoto => foto != null)
    : [];
  const motivoRaw = typeof row.motivo === 'string' ? row.motivo.trim() : '';
  const identidadVersion = versionEntera(row.identidad_version);
  return {
    oficio,
    status,
    numero: typeof row.numero === 'string' ? row.numero.trim() : '',
    entidad: typeof row.entidad === 'string' ? row.entidad.trim() : '',
    motivo: status === 'rechazada' && motivoRaw ? motivoRaw : null,
    identidadVersion,
    verificada: oficioVerificado({ status, identidadVersion, fotos }),
    fotos,
  };
}

/** Ignora oficios desconocidos y no convierte el legado en un oficio. */
export function parseMyMatriculas(raw: unknown): MyMatriculasBundle {
  const empty: MyMatriculasBundle = { oficios: [], legado: null };
  if (!raw || typeof raw !== 'object') return empty;
  const row = raw as Record<string, unknown>;
  const oficios = Array.isArray(row.oficios)
    ? row.oficios.map(parseOficioRow).filter((item): item is MyMatriculaOficio => item != null)
    : [];
  let legado: MyMatriculaLegado | null = null;
  if (row.legado && typeof row.legado === 'object') {
    const legacy = row.legado as Record<string, unknown>;
    const status = parseMatriculaStatus(legacy.status);
    if (status) {
      const fotos = Array.isArray(legacy.fotos)
        ? legacy.fotos.map(parseMatriculaFoto).filter((foto): foto is MyMatriculaFoto => foto != null)
        : [];
      const motivoRaw = typeof legacy.motivo === 'string' ? legacy.motivo.trim() : '';
      const identidadVersion = versionEntera(legacy.identidad_version);
      legado = {
        vinculo: 'sin_evidencia',
        status,
        numero: typeof legacy.numero === 'string' ? legacy.numero.trim() : '',
        entidad: typeof legacy.entidad === 'string' ? legacy.entidad.trim() : '',
        motivo: status === 'rechazada' && motivoRaw ? motivoRaw : null,
        identidadVersion,
        verificada: oficioVerificado({ status, identidadVersion, fotos }),
        fotos,
      };
    }
  }
  return { oficios, legado };
}

export function previousMatriculaPaths(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object') return [];
  const list = (raw as { previous_paths?: unknown }).previous_paths;
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const item of list) {
    const path = String(item ?? '').trim();
    if (path && !out.includes(path)) out.push(path);
  }
  return out;
}
