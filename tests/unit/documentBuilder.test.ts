import { describe, expect, it } from 'vitest';
import {
  BUILDER_PRESETS,
  buildBuilderDocumentTitle,
  buildBuilderFileName,
  buildDocumentRenderSpec,
  calculateSubtotalFromTotal,
  calculateTaxFromSubtotal,
  createBuilderFormFromPreset,
  extractExistingVendors,
  generateDocumentReference,
  validateDocumentBuilderForm,
} from '../../src/lib/documentBuilder';
import type { DocOpsDocument } from '../../src/lib/types';

function makeDoc(id: string, vendorName: string | null): DocOpsDocument {
  return {
    id,
    title: `Doc ${id}`,
    fileName: `${id}.png`,
    s3Key: `documents/${id}/${id}.png`,
    mimeType: 'image/png',
    vendorName,
  };
}

describe('BUILDER_PRESETS y createBuilderFormFromPreset', () => {
  it('incluye los 3 presets ejecutivos y genera referencias frescas', () => {
    expect(BUILDER_PRESETS.map((p) => p.id)).toEqual([
      'overcharge-invoice',
      'compliant-invoice',
      'new-contract',
    ]);

    const overcharge = createBuilderFormFromPreset('overcharge-invoice', new Date('2026-12-14T00:00:00Z'));
    expect(overcharge.documentType).toBe('INVOICE');
    expect(overcharge.totalAmount).toBe(1850);
    expect(overcharge.referenceNumber).toMatch(/^INV-2026-\d{4}$/);

    const contract = createBuilderFormFromPreset('new-contract', new Date('2026-12-14T00:00:00Z'));
    expect(contract.documentType).toBe('CONTRACT');
    expect(contract.monthlyCapUsd).toBe(850);
    expect(contract.referenceNumber).toMatch(/^CTR-2026-\d{4}$/);
  });
});

describe('extractExistingVendors', () => {
  it('extrae proveedores unicos ignorando nulos/vacios y ordenando en espanol', () => {
    const docs: readonly DocOpsDocument[] = [
      makeDoc('1', '  CloudHosting LATAM S.A.  '),
      makeDoc('2', 'cloudhosting latam s.a.'),
      makeDoc('3', null),
      makeDoc('4', '   '),
      makeDoc('5', 'Acme Networks'),
      makeDoc('6', 'Beta Storage'),
      makeDoc('7', 'Delta Ops'),
      makeDoc('8', 'Epsilon Sec'),
      makeDoc('9', 'Gamma AI'),
      makeDoc('10', 'Zeta Cloud'),
    ];

    const vendors = extractExistingVendors(docs);
    expect(vendors).toHaveLength(6);
    expect(vendors).toEqual([
      'Acme Networks',
      'Beta Storage',
      'CloudHosting LATAM S.A.',
      'Delta Ops',
      'Epsilon Sec',
      'Gamma AI',
    ]);
  });
});

describe('generateDocumentReference', () => {
  it('genera referencias con prefijo INV o CTR segun tipo y anio de referencia', () => {
    const seed = new Date('2027-03-10T12:00:00Z');
    expect(generateDocumentReference('INVOICE', seed)).toMatch(/^INV-2027-\d{4}$/);
    expect(generateDocumentReference('CONTRACT', seed)).toMatch(/^CTR-2027-\d{4}$/);
  });
});

describe('calculos de IVA 16%', () => {
  it('calcula IVA y total desde subtotal redondeado a centavos', () => {
    expect(calculateTaxFromSubtotal(1000)).toEqual({
      taxAmount: 160,
      totalAmount: 1160,
    });
    expect(calculateTaxFromSubtotal(-5)).toEqual({
      taxAmount: 0,
      totalAmount: 0,
    });
  });

  it('desglosa subtotal e IVA desde el total manteniendo suma exacta', () => {
    const result = calculateSubtotalFromTotal(1850);
    expect(result.subtotal).toBe(1594.83);
    expect(result.taxAmount).toBe(255.17);
    expect(Number((result.subtotal + result.taxAmount).toFixed(2))).toBe(1850);
  });
});

describe('validateDocumentBuilderForm', () => {
  it('valida formularios validos de factura y contrato', () => {
    const invoice = createBuilderFormFromPreset('compliant-invoice');
    expect(validateDocumentBuilderForm(invoice)).toEqual({ ok: true });

    const contract = createBuilderFormFromPreset('new-contract');
    expect(validateDocumentBuilderForm(contract)).toEqual({ ok: true });
  });

  it('reporta errores claros ante campos faltantes, fechas invalidas o montos fuera de rango', () => {
    const invalidInvoice = {
      ...createBuilderFormFromPreset('overcharge-invoice'),
      vendorName: ' ',
      referenceNumber: '',
      issueDate: '2026-02-31',
      secondaryDate: 'invalida',
      totalAmount: 0,
      conceptDescription: 'x',
    };

    const result = validateDocumentBuilderForm(invalidInvoice);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('buildDocumentRenderSpec, buildBuilderFileName y buildBuilderDocumentTitle', () => {
  it('construye especificacion optimizada para Textract en facturas y contratos', () => {
    const invoice = {
      ...createBuilderFormFromPreset('overcharge-invoice'),
      referenceNumber: 'INV-2026-4821',
    };
    const invoiceSpec = buildDocumentRenderSpec(invoice);
    expect(invoiceSpec.kind).toBe('INVOICE');
    expect(invoiceSpec.headerTitle).toContain('FACTURA');
    expect(invoiceSpec.totalsSummary?.totalAmount).toBe('$1,850.00 USD');
    expect(invoiceSpec.secondaryMetadataPairs.some((p) => p.value === 'INV-2026-4821')).toBe(true);
    expect(buildBuilderFileName(invoice)).toBe('factura-CloudHosting-LATAM-S.A.-INV-2026-4821.png');
    expect(buildBuilderDocumentTitle(invoice)).toBe(
      'Factura CloudHosting LATAM S.A. INV-2026-4821',
    );

    const contract = {
      ...createBuilderFormFromPreset('new-contract'),
      referenceNumber: 'CTR-2026-9012',
    };
    const contractSpec = buildDocumentRenderSpec(contract);
    expect(contractSpec.kind).toBe('CONTRACT');
    expect(contractSpec.headerTitle).toContain('CONTRATO');
    expect(
      contractSpec.metadataPairs.some(
        (p) => p.label === 'Tope Mensual Pactado:' && p.value === '$850.00 USD',
      ),
    ).toBe(true);
    expect(contractSpec.clauses).toHaveLength(2);
    expect(buildBuilderFileName(contract)).toBe('contrato-DataVault-Analytics-S.A.-CTR-2026-9012.png');
    expect(buildBuilderDocumentTitle(contract)).toBe(
      'Contrato DataVault Analytics S.A. CTR-2026-9012',
    );
  });
});
