import { describe, expect, it } from 'vitest';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  buildDocumentS3Key,
  deriveDocumentTitle,
  getFileExtension,
  inferUploadMimeType,
  sanitizeUploadFileName,
  validateUploadFile,
} from '../../src/lib/uploadHelpers';

describe('constantes y getFileExtension', () => {
  it('expone limite de 4.5 MB y extensiones permitidas', () => {
    expect(MAX_UPLOAD_BYTES).toBe(4_500_000);
    expect(ALLOWED_UPLOAD_EXTENSIONS).toEqual(['pdf', 'png', 'jpg', 'jpeg']);
  });

  it('extrae extensiones en minusculas sin punto y maneja bordes', () => {
    expect(getFileExtension('Factura-Enero.PDF')).toBe('pdf');
    expect(getFileExtension('  C:\\fakepath\\comprobante.final.JPEG  ')).toBe('jpeg');
    expect(getFileExtension('carpeta/recibo.Png')).toBe('png');
    expect(getFileExtension('sin_extension')).toBe('');
    expect(getFileExtension('archivo.')).toBe('');
    expect(getFileExtension('.pdf')).toBe('');
    expect(getFileExtension('')).toBe('');
  });
});

describe('inferUploadMimeType y validateUploadFile', () => {
  it('prioriza file.type normalizado y normaliza image/jpg a image/jpeg', () => {
    expect(
      inferUploadMimeType({
        name: 'archivo.sin-ext',
        size: 1024,
        type: ' Application/PDF; charset=binary ',
      }),
    ).toBe('application/pdf');

    expect(
      inferUploadMimeType({
        name: 'foto.png',
        size: 1024,
        type: 'IMAGE/JPG',
      }),
    ).toBe('image/jpeg');

    expect(
      inferUploadMimeType({
        name: 'captura.png',
        size: 1024,
        type: 'image/png',
      }),
    ).toBe('image/png');
  });

  it('usa respaldo por extension cuando file.type viene vacio o generico', () => {
    expect(
      inferUploadMimeType({
        name: 'contrato-2026.PDF',
        size: 2048,
        type: '',
      }),
    ).toBe('application/pdf');

    expect(
      inferUploadMimeType({
        name: 'escaneo.jpg',
        size: 2048,
        type: 'application/octet-stream',
      }),
    ).toBe('image/jpeg');

    expect(
      inferUploadMimeType({
        name: 'escaneo.png',
        size: 2048,
        type: 'binary/octet-stream',
      }),
    ).toBe('image/png');
  });

  it('rechaza formatos incompatibles o MIME explicito no soportado', () => {
    expect(
      inferUploadMimeType({
        name: 'falso.pdf',
        size: 100,
        type: 'text/plain',
      }),
    ).toBeNull();

    expect(
      inferUploadMimeType({
        name: 'hoja.xlsx',
        size: 100,
        type: '',
      }),
    ).toBeNull();
  });

  it('valida tamanos limite, vacios, nombres vacios y formatos no permitidos en espanol', () => {
    expect(
      validateUploadFile({
        name: 'factura-valida.pdf',
        size: MAX_UPLOAD_BYTES,
        type: 'application/pdf',
      }),
    ).toEqual({
      ok: true,
      mimeType: 'application/pdf',
    });

    const emptyName = validateUploadFile({ name: '   ', size: 100, type: 'application/pdf' });
    expect(emptyName.ok).toBe(false);
    if (!emptyName.ok) {
      expect(emptyName.reason).toContain('nombre');
    }

    const badFormat = validateUploadFile({ name: 'datos.csv', size: 500, type: 'text/csv' });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) {
      expect(badFormat.reason).toContain('PDF');
    }

    for (const badSize of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      const emptySize = validateUploadFile({
        name: 'vacio.png',
        size: badSize,
        type: 'image/png',
      });
      expect(emptySize.ok).toBe(false);
      if (!emptySize.ok) {
        expect(emptySize.reason.toLowerCase()).toContain('vac');
      }
    }

    const tooLarge = validateUploadFile({
      name: 'pesado.pdf',
      size: MAX_UPLOAD_BYTES + 1,
      type: 'application/pdf',
    });
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.reason).toContain('4.5 MB');
    }
  });
});

describe('sanitizeUploadFileName, buildDocumentS3Key y deriveDocumentTitle', () => {
  it('normaliza acentos NFD, espacios, caracteres especiales y puntos/guiones repetidos', () => {
    expect(sanitizeUploadFileName('Facturación Año 2026 — Café & Té (Final).PDF')).toBe(
      'Facturacion-Ano-2026-Cafe-Te-Final.pdf',
    );
    expect(sanitizeUploadFileName('..factura...final  --  v2.png')).toBe('factura.final-v2.png');
    expect(sanitizeUploadFileName('C:\\Docs\\contrato_cloudhosting 01.jpeg')).toBe(
      'contrato_cloudhosting-01.jpeg',
    );
  });

  it('evita nombres peligrosos o vacios y aplica respaldos documento.{ext} o documento', () => {
    expect(sanitizeUploadFileName('.')).toBe('documento');
    expect(sanitizeUploadFileName('..')).toBe('documento');
    expect(sanitizeUploadFileName('   ')).toBe('documento');
    expect(sanitizeUploadFileName('---###')).toBe('documento');
    expect(sanitizeUploadFileName('###.png')).toBe('documento.png');
    expect(sanitizeUploadFileName('...pdf')).toBe('documento.pdf');
    expect(sanitizeUploadFileName('.hidden')).toBe('documento.hidden');
  });

  it('acota la longitud maxima a 120 caracteres preservando la extension', () => {
    const longName = `${'contrato-'.repeat(20)}final.pdf`;
    const sanitized = sanitizeUploadFileName(longName);
    expect(sanitized.length).toBeLessThanOrEqual(120);
    expect(sanitized.endsWith('.pdf')).toBe(true);
    expect(sanitized.endsWith('-.pdf')).toBe(false);
  });

  it('construye llaves S3 canonicas y rechaza segmentos vacios o de path traversal', () => {
    expect(buildDocumentS3Key('doc-123', 'factura-enero.pdf')).toBe(
      'documents/doc-123/factura-enero.pdf',
    );

    expect(() => buildDocumentS3Key('', 'factura.pdf')).toThrow();
    expect(() => buildDocumentS3Key('   ', 'factura.pdf')).toThrow();
    expect(() => buildDocumentS3Key('.', 'factura.pdf')).toThrow();
    expect(() => buildDocumentS3Key('..', 'factura.pdf')).toThrow();
    expect(() => buildDocumentS3Key('a/b', 'factura.pdf')).toThrow();
    expect(() => buildDocumentS3Key('doc..1', 'factura.pdf')).toThrow();

    expect(() => buildDocumentS3Key('doc-123', '')).toThrow();
    expect(() => buildDocumentS3Key('doc-123', '.')).toThrow();
    expect(() => buildDocumentS3Key('doc-123', '..')).toThrow();
    expect(() => buildDocumentS3Key('doc-123', 'sub/factura.pdf')).toThrow();
    expect(() => buildDocumentS3Key('doc-123', 'sub\\factura.pdf')).toThrow();
    expect(() => buildDocumentS3Key('doc-123', 'factura..pdf')).toThrow();
  });

  it('deriva titulos limpios sin extension y usa respaldo para entradas vacias', () => {
    expect(deriveDocumentTitle('  C:\\Docs\\Factura   Marzo 2026 .pdf  ')).toBe(
      'Factura Marzo 2026',
    );
    expect(deriveDocumentTitle('contrato-cloudhosting-latam.png')).toBe(
      'contrato-cloudhosting-latam',
    );
    expect(deriveDocumentTitle('.png')).toBe('Documento sin título');
    expect(deriveDocumentTitle('..')).toBe('Documento sin título');
    expect(deriveDocumentTitle('   ')).toBe('Documento sin título');
  });
});
