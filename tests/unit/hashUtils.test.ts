import { describe, expect, it } from 'vitest';
import {
  computeSha256Hex,
  decodeS3ObjectKey,
  parseDocumentS3Key,
  type ParsedDocumentS3Key,
} from '../../amplify/functions/shared/hashUtils';

describe('hashUtils', () => {
  describe('computeSha256Hex', () => {
    it('calcula vectores SHA-256 conocidos para string vacio y textos ASCII', () => {
      expect(computeSha256Hex('')).toBe(
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      );
      expect(computeSha256Hex('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
      expect(computeSha256Hex('DocOps Copilot')).toBe(
        'bc5c28b816893a3fd52a37d483aa17065acc19dc153e5e82a2110a9d0b9535c3',
      );
    });

    it('produce el mismo digest de 64 hex minusculas para string, Buffer y Uint8Array', () => {
      const fromString = computeSha256Hex('abc');
      const fromBuffer = computeSha256Hex(Buffer.from('abc', 'utf8'));
      const fromUint8 = computeSha256Hex(new Uint8Array([0x61, 0x62, 0x63]));

      expect(fromString).toMatch(/^[0-9a-f]{64}$/);
      expect(fromBuffer).toBe(fromString);
      expect(fromUint8).toBe(fromString);
    });

    it('es deterministico y sensible a un cambio de 1 byte', () => {
      const payloadA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const payloadB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b]);

      const digestA1 = computeSha256Hex(payloadA);
      const digestA2 = computeSha256Hex(payloadA);
      const digestB = computeSha256Hex(payloadB);

      expect(digestA1).toBe(digestA2);
      expect(digestA1).not.toBe(digestB);
    });
  });

  describe('decodeS3ObjectKey', () => {
    it('retorna cadena vacia ante undefined o cadena vacia', () => {
      expect(decodeS3ObjectKey(undefined)).toBe('');
      expect(decodeS3ObjectKey('')).toBe('');
    });

    it('decodifica signos +, %20 y secuencias UTF-8 manteniendo %2B literal', () => {
      expect(decodeS3ObjectKey('documents/doc-1/factura+cloud%202026.pdf')).toBe(
        'documents/doc-1/factura cloud 2026.pdf',
      );
      expect(decodeS3ObjectKey('documents/doc-1/anexo%2B1%20%C3%BAltimo.png')).toBe(
        'documents/doc-1/anexo+1 último.png',
      );
    });

    it('retorna cadena vacia si la secuencia URI esta malformada', () => {
      expect(decodeS3ObjectKey('documents/doc-1/%E0%A4%A')).toBe('');
      expect(decodeS3ObjectKey('documents/doc-1/%ZZ.pdf')).toBe('');
    });
  });

  describe('parseDocumentS3Key', () => {
    it('parsea llaves validas bajo documents/{documentId}/{fileName}', () => {
      const parsed: ParsedDocumentS3Key | null = parseDocumentS3Key(
        'documents/doc-123/factura+cloudhosting%20latam.png',
      );

      expect(parsed).toEqual({
        s3Key: 'documents/doc-123/factura cloudhosting latam.png',
        documentId: 'doc-123',
        fileName: 'factura cloudhosting latam.png',
      });
    });

    it('soporta subcarpetas dentro de fileName', () => {
      const parsed = parseDocumentS3Key('documents/doc-456/2026/q1/contrato.pdf');

      expect(parsed).toEqual({
        s3Key: 'documents/doc-456/2026/q1/contrato.pdf',
        documentId: 'doc-456',
        fileName: '2026/q1/contrato.pdf',
      });
    });

    it('rechaza llaves fuera del prefijo documents/ o incompletas', () => {
      expect(parseDocumentS3Key(undefined)).toBeNull();
      expect(parseDocumentS3Key('')).toBeNull();
      expect(parseDocumentS3Key('uploads/doc-123/factura.png')).toBeNull();
      expect(parseDocumentS3Key('documents-archive/doc-123/factura.png')).toBeNull();
      expect(parseDocumentS3Key('documents/')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/')).toBeNull();
      expect(parseDocumentS3Key('documents//factura.png')).toBeNull();
      expect(parseDocumentS3Key('documents/   /factura.png')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/   ')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/%E0%A4%A')).toBeNull();
    });

    it('rechaza intentos de path traversal en crudo o codificados', () => {
      expect(parseDocumentS3Key('documents/./factura.png')).toBeNull();
      expect(parseDocumentS3Key('documents/../secret.png')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/./factura.png')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/../secret.png')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/..')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/%2e%2e/secret.png')).toBeNull();
      expect(parseDocumentS3Key('documents/doc-123/%2E/factura.png')).toBeNull();
    });
  });
});
