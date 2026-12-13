import { describe, expect, it } from 'vitest';
import {
  parseCopilotInline,
  parseCopilotMarkdown,
} from '../../src/lib/copilotMarkdown';

describe('parseCopilotInline', () => {
  it('tokeniza negritas, código inline y cifras monetarias USD manteniendo el orden', () => {
    const tokens = parseCopilotInline(
      'La **Factura CloudHosting** presentó +$350.00 USD sobre el tope en `contrato-1`.',
    );

    expect(tokens).toEqual([
      { kind: 'text', value: 'La ' },
      { kind: 'bold', value: 'Factura CloudHosting' },
      { kind: 'text', value: ' presentó ' },
      { kind: 'currency', value: '+$350.00 USD' },
      { kind: 'text', value: ' sobre el tope en ' },
      { kind: 'code', value: 'contrato-1' },
      { kind: 'text', value: '.' },
    ]);
  });

  it('trata marcadores sueltos o etiquetas HTML como texto plano seguro', () => {
    const tokens = parseCopilotInline('Texto con **sin cerrar y <script>alert(1)</script>');
    expect(tokens).toEqual([
      { kind: 'text', value: 'Texto con **sin cerrar y <script>alert(1)</script>' },
    ]);
  });
});

describe('parseCopilotMarkdown', () => {
  it('retorna arreglo vacío para contenido vacío o solo espacios', () => {
    expect(parseCopilotMarkdown('')).toEqual([]);
    expect(parseCopilotMarkdown('   \n  ')).toEqual([]);
  });

  it('parsea encabezados, párrafos, listas no ordenadas y listas numeradas', () => {
    const input = [
      '### Hallazgos Clave',
      '',
      'Se detectó un sobrecobro en CloudHosting LATAM.',
      '',
      '- **Tope pactado:** $1,200.00 USD',
      '- **Cobro real:** $1,550.00 USD',
      '',
      '1. Rechazar la factura en AppSync.',
      '2. Notificar al proveedor.',
    ].join('\n');

    const blocks = parseCopilotMarkdown(input);

    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toEqual({ kind: 'heading', text: 'Hallazgos Clave' });
    expect(blocks[1]).toEqual({
      kind: 'paragraph',
      tokens: [{ kind: 'text', value: 'Se detectó un sobrecobro en CloudHosting LATAM.' }],
    });
    expect(blocks[2]?.kind).toBe('unordered-list');
    if (blocks[2]?.kind === 'unordered-list') {
      expect(blocks[2].items).toHaveLength(2);
      expect(blocks[2].items[0]).toEqual([
        { kind: 'bold', value: 'Tope pactado:' },
        { kind: 'text', value: ' ' },
        { kind: 'currency', value: '$1,200.00 USD' },
      ]);
    }
    expect(blocks[3]?.kind).toBe('ordered-list');
    if (blocks[3]?.kind === 'ordered-list') {
      expect(blocks[3].items).toHaveLength(2);
    }
  });
});
