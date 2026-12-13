import { createHash } from 'node:crypto';

/**
 * Componentes validados de una llave de objeto S3 bajo el prefijo `documents/`.
 */
export interface ParsedDocumentS3Key {
  readonly s3Key: string;
  readonly documentId: string;
  readonly fileName: string;
}

const DOCUMENTS_PREFIX = 'documents/';

/**
 * Calcula el digest SHA-256 en hexadecimal minusculas (64 caracteres).
 */
export function computeSha256Hex(payload: Uint8Array | Buffer | string): string {
  const hash = createHash('sha256');
  if (typeof payload === 'string') {
    hash.update(payload, 'utf8');
  } else {
    hash.update(payload);
  }
  return hash.digest('hex');
}

/**
 * Decodifica una llave de objeto S3 proveniente de EventBridge (`+` -> espacio y percent-encoding).
 * Retorna cadena vacia si la entrada es vacia, no es string o contiene secuencias malformadas.
 */
export function decodeS3ObjectKey(rawKey: string | undefined): string {
  if (typeof rawKey !== 'string' || rawKey.length === 0) {
    return '';
  }

  try {
    return decodeURIComponent(rawKey.replace(/\+/g, ' '));
  } catch {
    return '';
  }
}

/**
 * Parsea y valida una llave S3 con formato `documents/{documentId}/{fileName}`.
 * Rechaza claves fuera del prefijo `documents/` o segmentos vacios / de path traversal.
 */
export function parseDocumentS3Key(rawKey: string | undefined): ParsedDocumentS3Key | null {
  const s3Key = decodeS3ObjectKey(rawKey);
  if (!s3Key.startsWith(DOCUMENTS_PREFIX)) {
    return null;
  }

  const segments = s3Key.split('/');
  if (segments.length < 3) {
    return null;
  }

  const hasInvalidSegment = segments.some((segment) => {
    const trimmed = segment.trim();
    return trimmed === '' || trimmed === '.' || trimmed === '..';
  });
  if (hasInvalidSegment) {
    return null;
  }

  const documentId = segments[1].trim();
  const fileName = segments.slice(2).join('/').trim();
  if (!documentId || !fileName) {
    return null;
  }

  return {
    s3Key,
    documentId,
    fileName,
  };
}
