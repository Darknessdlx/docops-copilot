export type CopilotInlineTokenKind = 'text' | 'bold' | 'code' | 'currency';

export interface CopilotInlineToken {
  readonly kind: CopilotInlineTokenKind;
  readonly value: string;
}

export type CopilotBlock =
  | {
      readonly kind: 'heading';
      readonly text: string;
    }
  | {
      readonly kind: 'paragraph';
      readonly tokens: readonly CopilotInlineToken[];
    }
  | {
      readonly kind: 'unordered-list';
      readonly items: readonly (readonly CopilotInlineToken[])[];
    }
  | {
      readonly kind: 'ordered-list';
      readonly items: readonly (readonly CopilotInlineToken[])[];
    };

const INLINE_TOKEN_REGEX =
  /(\*\*[^*\n]+?\*\*|`[^`\n]+?`|(?:[+-]\s*)?\$\d[\d,]*(?:\.\d+)?(?:\s*(?:USD|MXN|EUR))?)/g;

const HEADING_LINE_REGEX = /^#{1,3}\s+(.+)$/;
const UNORDERED_ITEM_REGEX = /^\s*(?:[-*•])\s+(.+)$/;
const ORDERED_ITEM_REGEX = /^\s*\d+[.)]\s+(.+)$/;

function pushMergedTextToken(
  tokens: CopilotInlineToken[],
  value: string,
): void {
  if (value.length === 0) {
    return;
  }

  const last = tokens[tokens.length - 1];
  if (last && last.kind === 'text') {
    tokens[tokens.length - 1] = {
      kind: 'text',
      value: `${last.value}${value}`,
    };
    return;
  }

  tokens.push({ kind: 'text', value });
}

function stripOuterBold(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('**') && trimmed.endsWith('**') && trimmed.length > 4) {
    return trimmed.slice(2, -2).trim();
  }
  return trimmed;
}

/**
 * Tokeniza texto inline de respuestas del Copiloto IA de manera segura (sin HTML crudo)
 * detectando negritas (`**...**`), código inline (`` `...` ``) y cifras monetarias USD/MXN/EUR.
 */
export function parseCopilotInline(text: string): readonly CopilotInlineToken[] {
  if (typeof text !== 'string' || text.length === 0) {
    return [];
  }

  const tokens: CopilotInlineToken[] = [];
  let cursor = 0;
  INLINE_TOKEN_REGEX.lastIndex = 0;

  let match = INLINE_TOKEN_REGEX.exec(text);
  while (match !== null) {
    const fullMatch = match[0];
    const startIndex = match.index;

    if (startIndex > cursor) {
      pushMergedTextToken(tokens, text.slice(cursor, startIndex));
    }

    if (fullMatch.startsWith('**') && fullMatch.endsWith('**') && fullMatch.length > 4) {
      tokens.push({
        kind: 'bold',
        value: fullMatch.slice(2, -2),
      });
    } else if (fullMatch.startsWith('`') && fullMatch.endsWith('`') && fullMatch.length > 2) {
      tokens.push({
        kind: 'code',
        value: fullMatch.slice(1, -1),
      });
    } else {
      tokens.push({
        kind: 'currency',
        value: fullMatch,
      });
    }

    cursor = startIndex + fullMatch.length;
    match = INLINE_TOKEN_REGEX.exec(text);
  }

  if (cursor < text.length) {
    pushMergedTextToken(tokens, text.slice(cursor));
  }

  return tokens;
}

/**
 * Convierte texto enriquecido devuelto por Amazon Bedrock en bloques estructurados
 * tipados (encabezados, párrafos y listas ordenadas/no ordenadas) libres de inyección HTML.
 */
export function parseCopilotMarkdown(content: string): readonly CopilotBlock[] {
  if (typeof content !== 'string' || content.trim().length === 0) {
    return [];
  }

  const normalized = content.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: CopilotBlock[] = [];

  let paragraphLines: string[] = [];
  let unorderedItems: (readonly CopilotInlineToken[])[] = [];
  let orderedItems: (readonly CopilotInlineToken[])[] = [];

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) {
      return;
    }
    const joined = paragraphLines.join(' ').trim();
    paragraphLines = [];
    if (joined.length > 0) {
      blocks.push({
        kind: 'paragraph',
        tokens: parseCopilotInline(joined),
      });
    }
  };

  const flushUnorderedList = (): void => {
    if (unorderedItems.length === 0) {
      return;
    }
    blocks.push({
      kind: 'unordered-list',
      items: unorderedItems,
    });
    unorderedItems = [];
  };

  const flushOrderedList = (): void => {
    if (orderedItems.length === 0) {
      return;
    }
    blocks.push({
      kind: 'ordered-list',
      items: orderedItems,
    });
    orderedItems = [];
  };

  const flushAll = (): void => {
    flushParagraph();
    flushUnorderedList();
    flushOrderedList();
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.length === 0) {
      flushAll();
      continue;
    }

    const headingMatch = HEADING_LINE_REGEX.exec(trimmed);
    if (headingMatch && headingMatch[1]) {
      flushAll();
      blocks.push({
        kind: 'heading',
        text: stripOuterBold(headingMatch[1]),
      });
      continue;
    }

    const unorderedMatch = UNORDERED_ITEM_REGEX.exec(rawLine);
    if (unorderedMatch && unorderedMatch[1]) {
      flushParagraph();
      flushOrderedList();
      unorderedItems.push(parseCopilotInline(unorderedMatch[1].trim()));
      continue;
    }

    const orderedMatch = ORDERED_ITEM_REGEX.exec(rawLine);
    if (orderedMatch && orderedMatch[1]) {
      flushParagraph();
      flushUnorderedList();
      orderedItems.push(parseCopilotInline(orderedMatch[1].trim()));
      continue;
    }

    flushUnorderedList();
    flushOrderedList();
    paragraphLines.push(trimmed);
  }

  flushAll();
  return blocks;
}
