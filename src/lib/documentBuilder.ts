import type { DocOpsDocument, DocOpsDocumentType } from './types';
import { sanitizeUploadFileName } from './uploadHelpers';

export type BuilderDocumentPresetId =
  | 'overcharge-invoice'
  | 'compliant-invoice'
  | 'new-contract';

export interface InvoiceBuilderInput {
  readonly vendorName: string;
  readonly invoiceNumber: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly contractReference: string;
  readonly conceptDescription: string;
  readonly subtotalAmount: number;
  readonly taxAmount: number;
  readonly totalAmount: number;
  readonly notes: string;
}

export interface ContractBuilderInput {
  readonly vendorName: string;
  readonly contractNumber: string;
  readonly startDate: string;
  readonly renewalDate: string;
  readonly monthlyCapUsd: number;
  readonly primaryClause: string;
}

export interface DocumentBuilderFormState {
  readonly documentType: DocOpsDocumentType;
  readonly vendorName: string;
  readonly referenceNumber: string;
  readonly issueDate: string;
  readonly secondaryDate: string;
  readonly contractReference: string;
  readonly conceptDescription: string;
  readonly subtotalAmount: number;
  readonly taxAmount: number;
  readonly totalAmount: number;
  readonly monthlyCapUsd: number;
  readonly clauseText: string;
  readonly notes: string;
}

export interface BuilderDocumentPreset {
  readonly id: BuilderDocumentPresetId;
  readonly label: string;
  readonly shortBadge: string;
  readonly description: string;
  readonly documentType: DocOpsDocumentType;
  readonly formDefaults: Omit<DocumentBuilderFormState, 'referenceNumber'>;
}

export interface RenderMetadataPair {
  readonly label: string;
  readonly value: string;
  readonly highlight?: boolean;
}

export interface RenderLineItem {
  readonly description: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly amount: string;
}

export interface RenderTotalsSummary {
  readonly subtotal: string;
  readonly taxLabel: string;
  readonly taxAmount: string;
  readonly totalLabel: string;
  readonly totalAmount: string;
}

export interface RenderContractClause {
  readonly heading: string;
  readonly body: string;
}

export interface DocumentRenderSpec {
  readonly kind: DocOpsDocumentType;
  readonly headerTitle: string;
  readonly headerSubtitle: string;
  readonly referenceNumber: string;
  readonly vendorName: string;
  readonly metadataPairs: readonly RenderMetadataPair[];
  readonly secondaryMetadataPairs: readonly RenderMetadataPair[];
  readonly lineItems: readonly RenderLineItem[];
  readonly totalsSummary?: RenderTotalsSummary;
  readonly clauses: readonly RenderContractClause[];
  readonly notes: readonly string[];
  readonly footerText: string;
}

export type DocumentBuilderValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly errors: readonly string[] };

export const DEFAULT_TAX_RATE = 0.16;
export const MAX_BUILDER_AMOUNT_USD = 10_000_000;
const MAX_EXISTING_VENDORS = 6;
const DATE_FORMAT_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function roundCurrencyCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatUsdValue(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `$${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

function isValidIsoDateString(rawDate: string): boolean {
  const trimmed = rawDate.trim();
  if (!DATE_FORMAT_REGEX.test(trimmed)) {
    return false;
  }

  const [yearStr, monthStr, dayStr] = trimmed.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }

  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function formatIsoDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDaysIso(baseIso: string, days: number): string {
  const safeBase = isValidIsoDateString(baseIso) ? baseIso : '2026-12-14';
  const [y, m, d] = safeBase.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 12) - 1, d ?? 14));
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoDate(dt);
}

export const BUILDER_PRESETS: readonly BuilderDocumentPreset[] = [
  {
    id: 'overcharge-invoice',
    label: 'Factura con sobrecobro',
    shortBadge: '+Sobrecobro',
    description:
      'CloudHosting LATAM por $1,850.00 USD para activar cruce contractual y alerta crítica.',
    documentType: 'INVOICE',
    formDefaults: {
      documentType: 'INVOICE',
      vendorName: 'CloudHosting LATAM S.A.',
      issueDate: '2026-12-14',
      secondaryDate: '2027-01-13',
      contractReference: 'CTR-CH-2026-001',
      conceptDescription:
        'Infraestructura Cloud Tier Business + Exceso de tráfico no autorizado',
      subtotalAmount: 1594.83,
      taxAmount: 255.17,
      totalAmount: 1850,
      monthlyCapUsd: 1200,
      clauseText:
        'Tope mensual autorizado de $1,200.00 USD; cualquier cargo excedente requiere orden de compra firmada.',
      notes: 'Cargo adicional por picos de ancho de banda sin orden de compra previa.',
    },
  },
  {
    id: 'compliant-invoice',
    label: 'Factura dentro del contrato',
    shortBadge: 'En rango',
    description:
      'CloudHosting LATAM por $1,080.00 USD dentro del tope mensual pactado.',
    documentType: 'INVOICE',
    formDefaults: {
      documentType: 'INVOICE',
      vendorName: 'CloudHosting LATAM S.A.',
      issueDate: '2026-12-14',
      secondaryDate: '2027-01-13',
      contractReference: 'CTR-CH-2026-001',
      conceptDescription: 'Suscripción mensual Cloud Tier Business (dentro de tope)',
      subtotalAmount: 931.03,
      taxAmount: 148.97,
      totalAmount: 1080,
      monthlyCapUsd: 1200,
      clauseText:
        'Facturación ordinaria cubierta dentro del tope mensual autorizado.',
      notes: 'Consumo regular dentro del límite contractual vigente.',
    },
  },
  {
    id: 'new-contract',
    label: 'Contrato nuevo proveedor',
    shortBadge: 'Contrato',
    description:
      'DataVault Analytics S.A. con tope de $850.00 USD/mes y cláusula de renovación.',
    documentType: 'CONTRACT',
    formDefaults: {
      documentType: 'CONTRACT',
      vendorName: 'DataVault Analytics S.A.',
      issueDate: '2026-12-01',
      secondaryDate: '2027-06-30',
      contractReference: 'CTR-DV-2026-001',
      conceptDescription: 'Plataforma mensual de analítica y respaldo empresarial',
      subtotalAmount: 732.76,
      taxAmount: 117.24,
      totalAmount: 850,
      monthlyCapUsd: 850,
      clauseText:
        'Renovación automática con aviso previo de 45 días y penalización del 20% por terminación anticipada.',
      notes: 'Acuerdo marco sujeto a revisión de Finanzas previo a facturación.',
    },
  },
] as const;

/**
 * Crea un estado inicial listo para el creador a partir de un preset preconfigurado.
 */
export function createBuilderFormFromPreset(
  presetId: BuilderDocumentPresetId,
  seedDate: Date = new Date(),
): DocumentBuilderFormState {
  const preset =
    BUILDER_PRESETS.find((item) => item.id === presetId) ?? BUILDER_PRESETS[0];
  if (!preset) {
    throw new Error('No hay presets disponibles para el creador de documentos.');
  }

  return {
    ...preset.formDefaults,
    referenceNumber: generateDocumentReference(preset.documentType, seedDate),
  };
}

/**
 * Extrae proveedores únicos no vacíos de los documentos existentes para acelerar pruebas de cruce.
 */
export function extractExistingVendors(
  documents: readonly DocOpsDocument[],
): readonly string[] {
  const seenLower = new Set<string>();
  const vendors: string[] = [];

  for (const doc of documents) {
    const rawVendor = typeof doc.vendorName === 'string' ? doc.vendorName.trim() : '';
    if (!rawVendor) {
      continue;
    }

    const normalizedKey = rawVendor.toLowerCase();
    if (seenLower.has(normalizedKey)) {
      continue;
    }

    seenLower.add(normalizedKey);
    vendors.push(rawVendor);
  }

  return vendors
    .sort((a, b) => a.localeCompare(b, 'es'))
    .slice(0, MAX_EXISTING_VENDORS);
}

/**
 * Genera una referencia única legible (INV-YYYY-XXXX o CTR-YYYY-XXXX) para evitar duplicados accidentales.
 */
export function generateDocumentReference(
  documentType: DocOpsDocumentType,
  seedDate: Date = new Date(),
): string {
  const prefix = documentType === 'CONTRACT' ? 'CTR' : 'INV';
  const year = Number.isNaN(seedDate.getTime()) ? 2026 : seedDate.getFullYear();

  let suffixNumber: number;
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const randomArray = new Uint32Array(1);
    globalThis.crypto.getRandomValues(randomArray);
    suffixNumber = 1000 + ((randomArray[0] ?? 0) % 9000);
  } else {
    suffixNumber = 1000 + Math.floor(Math.random() * 9000);
  }

  return `${prefix}-${year}-${suffixNumber}`;
}

/**
 * Calcula IVA y total USD redondeados a 2 decimales a partir de un subtotal.
 */
export function calculateTaxFromSubtotal(
  subtotal: number,
  taxRate: number = DEFAULT_TAX_RATE,
): { readonly taxAmount: number; readonly totalAmount: number } {
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    return { taxAmount: 0, totalAmount: 0 };
  }

  const safeRate = Number.isFinite(taxRate) && taxRate >= 0 ? taxRate : DEFAULT_TAX_RATE;
  const safeSubtotal = roundCurrencyCents(subtotal);
  const taxAmount = roundCurrencyCents(safeSubtotal * safeRate);
  const totalAmount = roundCurrencyCents(safeSubtotal + taxAmount);

  return { taxAmount, totalAmount };
}

/**
 * Desglosa subtotal e IVA redondeados a 2 decimales a partir del monto total USD.
 */
export function calculateSubtotalFromTotal(
  total: number,
  taxRate: number = DEFAULT_TAX_RATE,
): { readonly subtotal: number; readonly taxAmount: number } {
  if (!Number.isFinite(total) || total < 0) {
    return { subtotal: 0, taxAmount: 0 };
  }

  const safeRate = Number.isFinite(taxRate) && taxRate >= 0 ? taxRate : DEFAULT_TAX_RATE;
  const safeTotal = roundCurrencyCents(total);
  const subtotal = roundCurrencyCents(safeTotal / (1 + safeRate));
  const taxAmount = roundCurrencyCents(safeTotal - subtotal);

  return { subtotal, taxAmount };
}

/**
 * Valida los campos obligatorios y límites numéricos del creador antes de generar el PNG.
 */
export function validateDocumentBuilderForm(
  form: DocumentBuilderFormState,
): DocumentBuilderValidationResult {
  const errors: string[] = [];

  if (form.vendorName.trim().length < 2) {
    errors.push('Indica el nombre del proveedor (mínimo 2 caracteres).');
  }

  if (form.referenceNumber.trim().length < 2) {
    errors.push(
      form.documentType === 'CONTRACT'
        ? 'Indica el número de contrato.'
        : 'Indica el número de factura.',
    );
  }

  if (!isValidIsoDateString(form.issueDate)) {
    errors.push(
      form.documentType === 'CONTRACT'
        ? 'La fecha de inicio debe tener formato YYYY-MM-DD válido.'
        : 'La fecha de emisión debe tener formato YYYY-MM-DD válido.',
    );
  }

  if (!isValidIsoDateString(form.secondaryDate)) {
    errors.push(
      form.documentType === 'CONTRACT'
        ? 'La fecha de renovación debe tener formato YYYY-MM-DD válido.'
        : 'La fecha de vencimiento debe tener formato YYYY-MM-DD válido.',
    );
  }

  if (form.documentType === 'INVOICE') {
    if (form.conceptDescription.trim().length < 3) {
      errors.push('Describe el concepto principal de la factura.');
    }
    if (
      !Number.isFinite(form.totalAmount) ||
      form.totalAmount <= 0 ||
      form.totalAmount > MAX_BUILDER_AMOUNT_USD
    ) {
      errors.push('El monto total de la factura debe ser mayor a $0 y menor o igual a $10,000,000 USD.');
    }
    if (
      !Number.isFinite(form.subtotalAmount) ||
      form.subtotalAmount <= 0 ||
      form.subtotalAmount > MAX_BUILDER_AMOUNT_USD
    ) {
      errors.push('El subtotal de la factura debe ser un importe positivo válido.');
    }
    if (
      !Number.isFinite(form.taxAmount) ||
      form.taxAmount < 0 ||
      form.taxAmount > MAX_BUILDER_AMOUNT_USD
    ) {
      errors.push('El impuesto (IVA) de la factura no puede ser negativo.');
    }
  } else {
    if (
      !Number.isFinite(form.monthlyCapUsd) ||
      form.monthlyCapUsd <= 0 ||
      form.monthlyCapUsd > MAX_BUILDER_AMOUNT_USD
    ) {
      errors.push('El tope mensual pactado debe ser mayor a $0 y menor o igual a $10,000,000 USD.');
    }
    if (form.clauseText.trim().length < 5) {
      errors.push('Incluye el texto de la cláusula contractual principal.');
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true };
}

/**
 * Transforma el estado del formulario en una especificación visual optimizada para OCR de Amazon Textract.
 */
export function buildDocumentRenderSpec(
  form: DocumentBuilderFormState,
): DocumentRenderSpec {
  const vendor = form.vendorName.trim() || 'Proveedor PyME Demo S.A.';
  const ref = form.referenceNumber.trim() || generateDocumentReference(form.documentType);
  const issueDate = isValidIsoDateString(form.issueDate) ? form.issueDate.trim() : '2026-12-14';
  const secondaryDate = isValidIsoDateString(form.secondaryDate)
    ? form.secondaryDate.trim()
    : addDaysIso(issueDate, form.documentType === 'CONTRACT' ? 365 : 30);

  if (form.documentType === 'CONTRACT') {
    const capFormatted = `${formatUsdValue(roundCurrencyCents(form.monthlyCapUsd))} USD`;
    const clauseText =
      form.clauseText.trim() ||
      'Renovación automática con aviso previo de 60 días y penalización por cancelación anticipada.';
    const noteText = form.notes.trim();

    return {
      kind: 'CONTRACT',
      headerTitle: 'CONTRATO DE SERVICIOS / SERVICE AGREEMENT',
      headerSubtitle: `${vendor} - Acuerdo Marco de Suministro y Operacion`,
      referenceNumber: ref,
      vendorName: vendor,
      metadataPairs: [
        { label: 'Proveedor:', value: vendor },
        { label: 'Contrato No.:', value: ref },
        { label: 'Fecha de Inicio:', value: issueDate },
        { label: 'Fecha de Renovacion:', value: secondaryDate },
        { label: 'Divisa:', value: 'USD' },
        { label: 'Tope Mensual Pactado:', value: capFormatted, highlight: true },
        { label: 'Monthly Cap:', value: capFormatted, highlight: true },
      ],
      secondaryMetadataPairs: [],
      lineItems: [],
      clauses: [
        {
          heading: 'Clausula 1 - Tope Mensual Autorizado:',
          body: `El proveedor ${vendor} establece un Tope Mensual Pactado de ${capFormatted}. Cualquier cargo superior al limite mensual autorizado sin orden de compra firmada sera marcado como sobrecobro contractual.`,
        },
        {
          heading: 'Clausula 2 - Terminos y Condiciones Especiales:',
          body: clauseText,
        },
      ],
      notes: noteText ? [noteText] : [],
      footerText: `DocOps Copilot | Contrato ${ref} | Pagina 1 de 1`,
    };
  }

  const subtotal = roundCurrencyCents(form.subtotalAmount);
  const tax = roundCurrencyCents(form.taxAmount);
  const total = roundCurrencyCents(form.totalAmount);
  const concept = form.conceptDescription.trim() || 'Servicios empresariales contratados';
  const contractRef = form.contractReference.trim() || 'N/A';
  const extraNotes = form.notes.trim();

  const notes: string[] = [
    `Referencia contractual vinculada: ${contractRef} (${vendor}).`,
    `Importe total requerido para liquidacion: ${formatUsdValue(total)} USD.`,
  ];
  if (extraNotes) {
    notes.unshift(extraNotes);
  }

  return {
    kind: 'INVOICE',
    headerTitle: 'FACTURA COMERCIAL / INVOICE',
    headerSubtitle: `${vendor} - Comprobante Fiscal Digital y Detalle de Cobro`,
    referenceNumber: ref,
    vendorName: vendor,
    metadataPairs: [
      { label: 'Vendor:', value: vendor, highlight: true },
      { label: 'Contract Ref:', value: contractRef },
      { label: 'Bill To:', value: 'Administracion PyME Demo' },
      { label: 'Payment Terms:', value: 'Net 30 Days' },
    ],
    secondaryMetadataPairs: [
      { label: 'Invoice Number:', value: ref, highlight: true },
      { label: 'Invoice Date:', value: issueDate },
      { label: 'Due Date:', value: secondaryDate },
      { label: 'Currency:', value: 'USD', highlight: true },
    ],
    lineItems: [
      {
        description: concept,
        quantity: '1',
        unitPrice: formatUsdValue(subtotal),
        amount: formatUsdValue(subtotal),
      },
    ],
    totalsSummary: {
      subtotal: formatUsdValue(subtotal),
      taxLabel: 'Tax (16% IVA):',
      taxAmount: formatUsdValue(tax),
      totalLabel: 'TOTAL USD:',
      totalAmount: `${formatUsdValue(total)} USD`,
    },
    clauses: [],
    notes,
    footerText: `${vendor} | Factura ${ref} | Pagina 1 de 1`,
  };
}

/**
 * Construye un nombre de archivo seguro terminado en `.png` para Amazon S3.
 */
export function buildBuilderFileName(form: DocumentBuilderFormState): string {
  const kindPrefix = form.documentType === 'CONTRACT' ? 'contrato' : 'factura';
  const vendorPart = form.vendorName.trim() || 'proveedor';
  const refPart = form.referenceNumber.trim() || 'doc';
  const rawName = `${kindPrefix}-${vendorPart}-${refPart}.png`;
  const sanitized = sanitizeUploadFileName(rawName);
  return sanitized.endsWith('.png') ? sanitized : `${sanitized}.png`;
}

/**
 * Construye un título legible en español para la bandeja de auditoría de DocOps Copilot.
 */
export function buildBuilderDocumentTitle(form: DocumentBuilderFormState): string {
  const vendor = form.vendorName.trim() || 'Proveedor';
  const ref = form.referenceNumber.trim();
  const prefix = form.documentType === 'CONTRACT' ? 'Contrato' : 'Factura';
  return ref ? `${prefix} ${vendor} ${ref}` : `${prefix} ${vendor}`;
}
