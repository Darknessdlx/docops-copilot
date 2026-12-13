import { describe, expect, it } from 'vitest';
import {
  areVendorsEquivalent,
  normalizeVendorName,
} from '../../amplify/functions/shared/vendorNormalizer';

describe('vendorNormalizer', () => {
  describe('normalizeVendorName', () => {
    it('unifica variantes societarias de CloudHosting LATAM', () => {
      const expected = 'cloudhosting latam';

      expect(normalizeVendorName('CloudHosting LATAM S.A. de C.V.')).toBe(expected);
      expect(normalizeVendorName('CloudHosting LATAM S.A.')).toBe(expected);
      expect(normalizeVendorName('CloudHosting LATAM SA de CV')).toBe(expected);
      expect(normalizeVendorName('  cloudhosting   latam  ')).toBe(expected);
    });

    it('elimina acentos, puntuacion y simbolos', () => {
      expect(normalizeVendorName('Servicios Técnicos del Pacífico, S.A. de C.V.')).toBe(
        'servicios tecnicos del pacifico',
      );
      expect(normalizeVendorName('Logística & Energía (México), S. de R.L. de C.V.')).toBe(
        'logistica energia mexico',
      );
      expect(normalizeVendorName('Cloud-Hosting / LATAM_Tech!')).toBe(
        'cloud hosting latam tech',
      );
    });

    it('remueve sufijos societarios LATAM, US, EU y APAC al final del nombre', () => {
      expect(normalizeVendorName('Innova Cloud S.A.P.I. de C.V.')).toBe('innova cloud');
      expect(normalizeVendorName('Grupo Bursátil S.A.B. de C.V.')).toBe('grupo bursatil');
      expect(normalizeVendorName('Consultores Unidos S.C. de R.L.')).toBe('consultores unidos');
      expect(normalizeVendorName('Andes Digital S.A.S.')).toBe('andes digital');
      expect(normalizeVendorName('Sur Logística Ltda.')).toBe('sur logistica');
      expect(normalizeVendorName('Sur Logística Limitada')).toBe('sur logistica');
      expect(normalizeVendorName('Iberia Datos S.L.')).toBe('iberia datos');
      expect(normalizeVendorName('Acme, Inc.')).toBe('acme');
      expect(normalizeVendorName('Acme Incorporated')).toBe('acme');
      expect(normalizeVendorName('Acme L.L.C.')).toBe('acme');
      expect(normalizeVendorName('Acme LLP')).toBe('acme');
      expect(normalizeVendorName('Acme Corp.')).toBe('acme');
      expect(normalizeVendorName('Acme Corporation')).toBe('acme');
      expect(normalizeVendorName('Acme Limited')).toBe('acme');
      expect(normalizeVendorName('Acme PLC')).toBe('acme');
      expect(normalizeVendorName('Acme GmbH')).toBe('acme');
      expect(normalizeVendorName('Acme AG')).toBe('acme');
      expect(normalizeVendorName('Acme B.V.')).toBe('acme');
      expect(normalizeVendorName('Acme N.V.')).toBe('acme');
    });

    it('elimina iterativamente sufijos encadenados sin vaciar nombres de un solo token', () => {
      expect(normalizeVendorName('Acme Co., Ltd.')).toBe('acme');
      expect(normalizeVendorName('Beta Pte. Ltd.')).toBe('beta');
      expect(normalizeVendorName('Gamma Pty Ltd')).toBe('gamma');
      expect(normalizeVendorName('Orion Holdings S.A. de C.V. LLC')).toBe('orion holdings');
      expect(normalizeVendorName('Company')).toBe('company');
      expect(normalizeVendorName('Limited')).toBe('limited');
      expect(normalizeVendorName('S.A.')).toBe('s a');
    });

    it('retorna cadena vacia para null, undefined, espacios o solo simbolos', () => {
      expect(normalizeVendorName(null)).toBe('');
      expect(normalizeVendorName(undefined)).toBe('');
      expect(normalizeVendorName('')).toBe('');
      expect(normalizeVendorName('   ')).toBe('');
      expect(normalizeVendorName('...---///()')).toBe('');
    });
  });

  describe('areVendorsEquivalent', () => {
    it('retorna true cuando dos razones sociales normalizan igual y no son vacias', () => {
      expect(
        areVendorsEquivalent('CloudHosting LATAM S.A. de C.V.', 'CloudHosting LATAM S.A.'),
      ).toBe(true);
      expect(areVendorsEquivalent('Técnica Pacífico, S.A.', 'Tecnica Pacifico SA de CV')).toBe(
        true,
      );
    });

    it('retorna false cuando difieren o alguno normaliza a vacio', () => {
      expect(areVendorsEquivalent('CloudHosting LATAM S.A.', 'CloudStorage LATAM S.A.')).toBe(
        false,
      );
      expect(areVendorsEquivalent('', '')).toBe(false);
      expect(areVendorsEquivalent(null, undefined)).toBe(false);
      expect(areVendorsEquivalent('---', 'CloudHosting')).toBe(false);
    });
  });
});
