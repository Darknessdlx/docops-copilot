export const MAX_UPLOAD_BYTES = 4_500_000;

export const ALLOWED_UPLOAD_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg'] as const;

export type AllowedUploadMimeType = 'application/pdf' | 'image/png' | 'image/jpeg';

export interface UploadFileDescriptor {
  readonly name: string;
  readonly size: number;
  readonly type: string;
}

export type UploadValidationResult =
  | { readonly ok: true; readonly mimeType: AllowedUploadMimeType }
  | { readonly ok: false; readonly reason: string };

const MAX_SANITIZED_FILENAME_CHARS = 120;
const MAX_SANITIZED_EXTENSION_CHARS = 20;
const FALLBACK_FILENAME_STEM = 'documento';
const FALLBACK_DOCUMENT_TITLE = 'Documento sin título';
const COMBINING_DIACRITICS_REGEX = /[\u0300-\u036f]/g;

const MIME_TYPE_MAP: Readonly<Record<string, AllowedUploadMimeType>> = {
  'application/pdf': 'application/pdf',
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
};

const EXTENSION_TO_MIME_MAP: Readonly<Record<string, AllowedUploadMimeType>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

const GENERIC_BINARY_MIMES = new Set(['application/octet-stream', 'binary/octet-stream']);

function extractBaseName(rawName: string): string {
  if (typeof rawName !== 'string') {
    return '';
  }
  const trimmed = rawName.trim();
  if (!trimmed) {
    return '';
  }
  const segments = trimmed.split(/[\\/]/);
  return (segments[segments.length - 1] ?? '').trim();
}

function normalizeRawMimeType(rawType: string): string {
  if (typeof rawType !== 'string') {
    return '';
  }
  const baseType = rawType.split(';')[0] ?? '';
  return baseType.trim().toLowerCase();
}

function assertValidS3Segment(value: string, label: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (
    trimmed.length === 0 ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..')
  ) {
    throw new Error(`Segmento S3 inválido para ${label}.`);
  }
  return trimmed;
}

/**
 * Obtiene la extensión de archivo en minúsculas y sin punto inicial.
 */
export function getFileExtension(name: string): string {
  const baseName = extractBaseName(name);
  if (!baseName) {
    return '';
  }

  const lastDot = baseName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === baseName.length - 1) {
    return '';
  }

  return baseName.slice(lastDot + 1).toLowerCase();
}

/**
 * Infiere el MIME permitido priorizando `file.type` normalizado y respaldándose en la extensión.
 */
export function inferUploadMimeType(file: UploadFileDescriptor): AllowedUploadMimeType | null {
  const normalizedMime = normalizeRawMimeType(file.type);

  if (normalizedMime in MIME_TYPE_MAP) {
    return MIME_TYPE_MAP[normalizedMime] ?? null;
  }

  if (normalizedMime.length > 0 && !GENERIC_BINARY_MIMES.has(normalizedMime)) {
    return null;
  }

  const extension = getFileExtension(file.name);
  return EXTENSION_TO_MIME_MAP[extension] ?? null;
}

/**
 * Valida nombre, formato permitido (PDF/PNG/JPG/JPEG) y tamaño (> 0 y <= 4.5 MB).
 */
export function validateUploadFile(file: UploadFileDescriptor): UploadValidationResult {
  const baseName = extractBaseName(file.name);
  if (baseName.length === 0) {
    return {
      ok: false,
      reason: 'El nombre del archivo es obligatorio.',
    };
  }

  const mimeType = inferUploadMimeType(file);
  if (mimeType === null) {
    return {
      ok: false,
      reason: 'Formato no permitido. Solo se aceptan archivos PDF, PNG, JPG o JPEG.',
    };
  }

  if (typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      reason: 'El archivo está vacío o tiene un tamaño inválido.',
    };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      reason: 'El archivo excede el límite máximo permitido de 4.5 MB.',
    };
  }

  return {
    ok: true,
    mimeType,
  };
}

/**
 * Normaliza el nombre de archivo para usar en llaves S3 seguras (ASCII, máx. 120 chars).
 */
export function sanitizeUploadFileName(name: string): string {
  const baseName = extractBaseName(name);
  if (!baseName || baseName === '.' || baseName === '..') {
    return FALLBACK_FILENAME_STEM;
  }

  const ascii = baseName.normalize('NFD').replace(COMBINING_DIACRITICS_REGEX, '');
  const lastDot = ascii.lastIndexOf('.');

  let rawStem = ascii;
  let rawExt = '';
  if (lastDot >= 0) {
    rawStem = ascii.slice(0, lastDot);
    rawExt = ascii.slice(lastDot + 1);
  }

  const cleanExt = rawExt
    .replace(/[^A-Za-z0-9]/g, '')
    .toLowerCase()
    .slice(0, MAX_SANITIZED_EXTENSION_CHARS);

  const cleanStem = rawStem
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');

  let resolvedStem = cleanStem.length > 0 ? cleanStem : FALLBACK_FILENAME_STEM;
  if (resolvedStem === '.' || resolvedStem === '..') {
    resolvedStem = FALLBACK_FILENAME_STEM;
  }

  if (cleanExt.length > 0) {
    const maxStemChars = Math.max(1, MAX_SANITIZED_FILENAME_CHARS - 1 - cleanExt.length);
    const boundedStem = resolvedStem
      .slice(0, maxStemChars)
      .replace(/^[.-]+|[.-]+$/g, '');
    const finalStem = boundedStem.length > 0 ? boundedStem : FALLBACK_FILENAME_STEM.slice(0, maxStemChars);
    return `${finalStem}.${cleanExt}`;
  }

  const bounded = resolvedStem
    .slice(0, MAX_SANITIZED_FILENAME_CHARS)
    .replace(/^[.-]+|[.-]+$/g, '');

  if (!bounded || bounded === '.' || bounded === '..') {
    return FALLBACK_FILENAME_STEM;
  }

  return bounded;
}

/**
 * Construye la llave S3 canónica `documents/{documentId}/{sanitizedFileName}` validando segmentos.
 */
export function buildDocumentS3Key(documentId: string, sanitizedFileName: string): string {
  const safeDocId = assertValidS3Segment(documentId, 'documentId');
  const safeFileName = assertValidS3Segment(sanitizedFileName, 'sanitizedFileName');
  return `documents/${safeDocId}/${safeFileName}`;
}

/**
 * Deriva un título legible sin extensión ni espacios redundantes a partir del nombre de archivo.
 */
export function deriveDocumentTitle(fileName: string): string {
  const baseName = extractBaseName(fileName);
  if (!baseName) {
    return FALLBACK_DOCUMENT_TITLE;
  }

  const withoutExtension = baseName.replace(/\.[^.]*$/, '').replace(/\s+/g, ' ').trim();
  if (!withoutExtension || withoutExtension === '.' || withoutExtension === '..') {
    return FALLBACK_DOCUMENT_TITLE;
  }

  return withoutExtension;
}
