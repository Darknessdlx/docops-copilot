import type { DocumentRenderSpec } from './documentBuilder';

export const CANVAS_DOC_WIDTH = 1240;
export const CANVAS_DOC_HEIGHT = 1650;

const PALETTE = {
  white: '#FFFFFF',
  navy: '#0F172A',
  slateDark: '#1E293B',
  slateMuted: '#475569',
  surfaceLight: '#F8FAFC',
  surfaceTint: '#F1F5F9',
  totalBg: '#EEF2FF',
  borderDark: '#64748B',
  borderMedium: '#94A3B8',
  borderLight: '#CBD5E1',
  rowDivider: '#E2E8F0',
  accentBlue: '#38BDF8',
  accentIndigo: '#4F46E5',
  headerMuted: '#E2E8F0',
} as const;

const SANS_FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [''];
  }

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        // Cortar palabras extremadamente largas para evitar desbordamiento horizontal
        let chunk = '';
        for (const ch of word) {
          const nextChunk = chunk + ch;
          if (ctx.measureText(nextChunk).width <= maxWidth) {
            chunk = nextChunk;
          } else {
            if (chunk) {
              lines.push(chunk);
            }
            chunk = ch;
          }
        }
        current = chunk;
      }
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

function drawWrappedBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): number {
  const lines = wrapCanvasText(ctx, text, maxWidth);
  let cursorY = y;
  for (const line of lines) {
    ctx.fillText(line, x, cursorY);
    cursorY += lineHeight;
  }
  return cursorY;
}

function fillStrokeRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fillStyle: string,
  strokeStyle: string,
  lineWidth: number = 2,
): void {
  ctx.fillStyle = fillStyle;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.strokeRect(x + lineWidth / 2, y + lineWidth / 2, w - lineWidth, h - lineWidth);
}

function renderInvoiceOnCanvas(ctx: CanvasRenderingContext2D, spec: DocumentRenderSpec): void {
  const margin = 60;
  const contentWidth = CANVAS_DOC_WIDTH - margin * 2;

  // Cabecera navy de alto contraste
  ctx.fillStyle = PALETTE.navy;
  ctx.fillRect(margin, 52, contentWidth, 148);
  ctx.fillStyle = PALETTE.accentBlue;
  ctx.fillRect(margin, 194, contentWidth, 6);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.white;
  ctx.font = `700 36px ${SANS_FONT}`;
  ctx.fillText(spec.headerTitle, margin + 36, 76, contentWidth - 72);

  ctx.fillStyle = PALETTE.headerMuted;
  ctx.font = `500 22px ${SANS_FONT}`;
  ctx.fillText(spec.headerSubtitle, margin + 36, 134, contentWidth - 72);

  // Tarjetas paralelas para Textract AnalyzeExpense
  const cardY = 232;
  const cardHeight = 252;
  const leftCardW = 592;
  const gapW = 24;
  const rightCardX = margin + leftCardW + gapW;
  const rightCardW = contentWidth - leftCardW - gapW;

  fillStrokeRect(ctx, margin, cardY, leftCardW, cardHeight, PALETTE.surfaceLight, PALETTE.borderLight);
  fillStrokeRect(ctx, rightCardX, cardY, rightCardW, cardHeight, PALETTE.surfaceLight, PALETTE.borderLight);

  let leftY = cardY + 26;
  for (const pair of spec.metadataPairs) {
    ctx.fillStyle = pair.highlight ? PALETTE.navy : PALETTE.slateDark;
    ctx.font = `${pair.highlight ? '700' : '500'} 22px ${SANS_FONT}`;
    ctx.fillText(`${pair.label} ${pair.value}`, margin + 24, leftY, leftCardW - 48);
    leftY += 54;
  }

  let rightY = cardY + 26;
  for (const pair of spec.secondaryMetadataPairs) {
    ctx.fillStyle = pair.highlight ? PALETTE.navy : PALETTE.slateDark;
    ctx.font = `${pair.highlight ? '700' : '500'} 22px ${SANS_FONT}`;
    ctx.fillText(`${pair.label} ${pair.value}`, rightCardX + 24, rightY, rightCardW - 48);
    rightY += 54;
  }

  // Encabezado de partidas
  const tableTitleY = 532;
  ctx.fillStyle = PALETTE.navy;
  ctx.font = `700 24px ${SANS_FONT}`;
  ctx.fillText('DETALLE DE PARTIDAS FACTURADAS', margin, tableTitleY);

  const tableY = 578;
  const headerH = 66;
  const colDescX = margin + 22;
  const colQtyRightX = margin + 694;
  const colUnitRightX = margin + 900;
  const colTotalRightX = margin + contentWidth - 22;

  fillStrokeRect(ctx, margin, tableY, contentWidth, headerH, PALETTE.surfaceTint, PALETTE.borderLight);
  ctx.fillStyle = PALETTE.borderDark;
  ctx.fillRect(margin, tableY + headerH - 3, contentWidth, 3);

  ctx.fillStyle = PALETTE.navy;
  ctx.font = `700 22px ${SANS_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('Descripcion', colDescX, tableY + 20);
  ctx.textAlign = 'right';
  ctx.fillText('Cant', colQtyRightX, tableY + 20);
  ctx.fillText('Precio Unit', colUnitRightX, tableY + 20);
  ctx.fillText('Importe', colTotalRightX, tableY + 20);

  let rowY = tableY + headerH;
  const descMaxWidth = 580;

  for (let i = 0; i < spec.lineItems.length; i += 1) {
    const item = spec.lineItems[i];
    if (!item) {
      continue;
    }

    ctx.font = `500 22px ${SANS_FONT}`;
    const descLines = wrapCanvasText(ctx, item.description, descMaxWidth);
    const rowH = Math.max(82, descLines.length * 32 + 34);

    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(margin, rowY, contentWidth, rowH);
    ctx.fillStyle = PALETTE.borderLight;
    ctx.fillRect(margin, rowY, 2, rowH);
    ctx.fillRect(margin + contentWidth - 2, rowY, 2, rowH);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.slateDark;
    let descCursorY = rowY + 22;
    for (const line of descLines) {
      ctx.fillText(line, colDescX, descCursorY);
      descCursorY += 32;
    }

    const numericY = rowY + 24;
    ctx.textAlign = 'right';
    ctx.font = `500 22px ${MONO_FONT}`;
    ctx.fillStyle = PALETTE.slateDark;
    ctx.fillText(item.quantity, colQtyRightX, numericY);
    ctx.fillText(item.unitPrice, colUnitRightX, numericY);
    ctx.font = `700 22px ${MONO_FONT}`;
    ctx.fillStyle = PALETTE.navy;
    ctx.fillText(item.amount, colTotalRightX, numericY);

    ctx.fillStyle =
      i === spec.lineItems.length - 1 ? PALETTE.borderMedium : PALETTE.rowDivider;
    ctx.fillRect(margin, rowY + rowH - 2, contentWidth, 2);
    rowY += rowH;
  }

  // Bloque de totales
  const totalsY = Math.max(rowY + 46, 864);
  const totalsX = margin + 500;
  const totalsW = contentWidth - 500;
  const totalsH = 260;

  if (spec.totalsSummary) {
    fillStrokeRect(
      ctx,
      totalsX,
      totalsY,
      totalsW,
      totalsH,
      PALETTE.surfaceLight,
      PALETTE.borderMedium,
    );

    const tLabelX = totalsX + 26;
    const tValueX = totalsX + totalsW - 26;

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.slateMuted;
    ctx.font = `600 22px ${SANS_FONT}`;
    ctx.fillText('Subtotal:', tLabelX, totalsY + 28);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.navy;
    ctx.font = `600 24px ${MONO_FONT}`;
    ctx.fillText(spec.totalsSummary.subtotal, tValueX, totalsY + 26);

    ctx.fillStyle = PALETTE.rowDivider;
    ctx.fillRect(totalsX + 20, totalsY + 76, totalsW - 40, 1);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.slateMuted;
    ctx.font = `600 22px ${SANS_FONT}`;
    ctx.fillText(spec.totalsSummary.taxLabel, tLabelX, totalsY + 96);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.navy;
    ctx.font = `600 24px ${MONO_FONT}`;
    ctx.fillText(spec.totalsSummary.taxAmount, tValueX, totalsY + 94);

    ctx.fillStyle = PALETTE.navy;
    ctx.fillRect(totalsX, totalsY + 148, totalsW, 3);
    ctx.fillStyle = PALETTE.totalBg;
    ctx.fillRect(totalsX + 2, totalsY + 151, totalsW - 4, totalsH - 153);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.navy;
    ctx.font = `700 24px ${SANS_FONT}`;
    ctx.fillText(spec.totalsSummary.totalLabel, tLabelX, totalsY + 188);

    ctx.textAlign = 'right';
    ctx.font = `700 32px ${MONO_FONT}`;
    ctx.fillText(spec.totalsSummary.totalAmount, tValueX, totalsY + 182);
  }

  // Observaciones fiscales
  const notesY = totalsY + totalsH + 56;
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.navy;
  ctx.font = `700 23px ${SANS_FONT}`;
  ctx.fillText('OBSERVACIONES Y REFERENCIA CONTRACTUAL', margin, notesY);
  ctx.fillStyle = PALETTE.borderMedium;
  ctx.fillRect(margin, notesY + 38, contentWidth, 2);

  let noteCursorY = notesY + 60;
  ctx.fillStyle = PALETTE.slateDark;
  ctx.font = `500 21px ${SANS_FONT}`;
  for (const note of spec.notes) {
    if (noteCursorY > 1470) {
      break;
    }
    noteCursorY = drawWrappedBlock(ctx, `- ${note}`, margin, noteCursorY, contentWidth, 34);
    noteCursorY += 10;
  }

  // Pie de pagina
  ctx.fillStyle = PALETTE.borderLight;
  ctx.fillRect(margin, 1546, contentWidth, 2);
  ctx.fillStyle = PALETTE.slateMuted;
  ctx.font = `500 20px ${SANS_FONT}`;
  ctx.fillText(spec.footerText, margin, 1572, contentWidth);
}

function renderContractOnCanvas(ctx: CanvasRenderingContext2D, spec: DocumentRenderSpec): void {
  const margin = 64;
  const contentWidth = CANVAS_DOC_WIDTH - margin * 2;

  ctx.fillStyle = PALETTE.navy;
  ctx.fillRect(margin, 52, contentWidth, 148);
  ctx.fillStyle = PALETTE.accentIndigo;
  ctx.fillRect(margin, 194, contentWidth, 6);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.white;
  ctx.font = `700 34px ${SANS_FONT}`;
  ctx.fillText(spec.headerTitle, margin + 36, 76, contentWidth - 72);

  ctx.fillStyle = PALETTE.headerMuted;
  ctx.font = `500 22px ${SANS_FONT}`;
  ctx.fillText(spec.headerSubtitle, margin + 36, 134, contentWidth - 72);

  // Seccion 1: Identificacion y tope
  ctx.fillStyle = PALETTE.navy;
  ctx.font = `700 24px ${SANS_FONT}`;
  ctx.fillText('1. IDENTIFICACION Y TERMINOS ECONOMICOS', margin, 236);
  ctx.fillStyle = PALETTE.borderDark;
  ctx.fillRect(margin, 274, contentWidth, 3);

  const metaBoxY = 296;
  const rowStep = 50;
  const metaBoxHeight = spec.metadataPairs.length * rowStep + 28;
  fillStrokeRect(
    ctx,
    margin,
    metaBoxY,
    contentWidth,
    metaBoxHeight,
    PALETTE.surfaceLight,
    PALETTE.borderLight,
  );

  let cursorY = metaBoxY + 22;
  for (let i = 0; i < spec.metadataPairs.length; i += 1) {
    const pair = spec.metadataPairs[i];
    if (!pair) {
      continue;
    }

    ctx.fillStyle = pair.highlight ? PALETTE.navy : PALETTE.slateMuted;
    ctx.font = `${pair.highlight ? '700' : '600'} 22px ${SANS_FONT}`;
    ctx.fillText(pair.label, margin + 28, cursorY, 360);

    ctx.fillStyle = PALETTE.navy;
    ctx.font = `${pair.highlight ? '700' : '600'} 22px ${pair.highlight ? MONO_FONT : SANS_FONT}`;
    ctx.fillText(pair.value, margin + 400, cursorY, contentWidth - 428);

    if (i < spec.metadataPairs.length - 1) {
      ctx.fillStyle = PALETTE.rowDivider;
      ctx.fillRect(margin + 24, cursorY + 38, contentWidth - 48, 1);
    }
    cursorY += rowStep;
  }

  // Seccion 2: Clausulas
  const clausesSectionY = metaBoxY + metaBoxHeight + 44;
  ctx.fillStyle = PALETTE.navy;
  ctx.font = `700 24px ${SANS_FONT}`;
  ctx.fillText('2. CLAUSULAS CONTRACTUALES PRINCIPALES', margin, clausesSectionY);
  ctx.fillStyle = PALETTE.borderDark;
  ctx.fillRect(margin, clausesSectionY + 38, contentWidth, 3);

  let clauseY = clausesSectionY + 60;
  for (const clause of spec.clauses) {
    if (clauseY > 1300) {
      break;
    }
    ctx.fillStyle = PALETTE.accentIndigo;
    ctx.fillRect(margin, clauseY + 2, 8, 28);

    ctx.fillStyle = PALETTE.navy;
    ctx.font = `700 22px ${SANS_FONT}`;
    ctx.fillText(clause.heading, margin + 22, clauseY, contentWidth - 28);
    clauseY += 38;

    ctx.fillStyle = PALETTE.slateDark;
    ctx.font = `500 21px ${SANS_FONT}`;
    clauseY = drawWrappedBlock(ctx, clause.body, margin + 22, clauseY, contentWidth - 28, 34);
    clauseY += 20;
  }

  if (spec.notes.length > 0 && clauseY < 1320) {
    ctx.fillStyle = PALETTE.slateMuted;
    ctx.font = `500 20px ${SANS_FONT}`;
    for (const note of spec.notes) {
      drawWrappedBlock(ctx, `Nota: ${note}`, margin + 22, clauseY, contentWidth - 28, 32);
    }
  }

  // Firmas y pie
  const sigBoxY = 1384;
  ctx.fillStyle = PALETTE.borderMedium;
  ctx.fillRect(margin, sigBoxY, contentWidth, 2);

  ctx.fillStyle = PALETTE.navy;
  ctx.fillRect(margin + 24, sigBoxY + 66, 460, 2);
  ctx.font = `700 21px ${SANS_FONT}`;
  ctx.fillText(spec.vendorName, margin + 24, sigBoxY + 82, 460);
  ctx.fillStyle = PALETTE.slateMuted;
  ctx.font = `500 19px ${SANS_FONT}`;
  ctx.fillText('Representante Legal del Proveedor', margin + 24, sigBoxY + 114, 460);

  ctx.fillStyle = PALETTE.navy;
  ctx.fillRect(margin + 628, sigBoxY + 66, 460, 2);
  ctx.font = `700 21px ${SANS_FONT}`;
  ctx.fillText('Administracion Financiera PyME', margin + 628, sigBoxY + 82, 460);
  ctx.fillStyle = PALETTE.slateMuted;
  ctx.font = `500 19px ${SANS_FONT}`;
  ctx.fillText('Direccion de Finanzas y Compras', margin + 628, sigBoxY + 114, 460);

  ctx.fillStyle = PALETTE.borderLight;
  ctx.fillRect(margin, 1554, contentWidth, 2);
  ctx.fillStyle = PALETTE.slateMuted;
  ctx.font = `500 20px ${SANS_FONT}`;
  ctx.fillText(spec.footerText, margin, 1578, contentWidth);
}

/**
 * Dibuja un documento de alto contraste (1240 x 1650 px) optimizado para Amazon Textract en un <canvas>.
 */
export function renderDocumentSpecToCanvas(
  canvas: HTMLCanvasElement,
  spec: DocumentRenderSpec,
): void {
  if (canvas.width !== CANVAS_DOC_WIDTH) {
    canvas.width = CANVAS_DOC_WIDTH;
  }
  if (canvas.height !== CANVAS_DOC_HEIGHT) {
    canvas.height = CANVAS_DOC_HEIGHT;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el contexto 2D del lienzo HTML5.');
  }

  ctx.save();
  ctx.fillStyle = PALETTE.white;
  ctx.fillRect(0, 0, CANVAS_DOC_WIDTH, CANVAS_DOC_HEIGHT);

  if (spec.kind === 'CONTRACT') {
    renderContractOnCanvas(ctx, spec);
  } else {
    renderInvoiceOnCanvas(ctx, spec);
  }
  ctx.restore();
}

/**
 * Genera un archivo PNG real en memoria a partir del formulario del creador para subirlo a Amazon S3.
 */
export async function renderDocumentSpecToPngFile(
  spec: DocumentRenderSpec,
  fileName: string,
): Promise<File> {
  const canvas = window.document.createElement('canvas');
  renderDocumentSpecToCanvas(canvas, spec);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (generatedBlob) => {
        if (generatedBlob) {
          resolve(generatedBlob);
          return;
        }
        reject(new Error('No se pudo exportar la imagen PNG desde el lienzo HTML5.'));
      },
      'image/png',
    );
  });

  const normalizedName = fileName.trim().endsWith('.png') ? fileName.trim() : `${fileName.trim()}.png`;
  return new File([blob], normalizedName, { type: 'image/png' });
}
