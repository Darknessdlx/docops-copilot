import { describe, expect, it } from 'vitest';
import {
  CACHE_SAVED_USD_BY_DOCUMENT_TYPE,
  DEFAULT_CACHE_SAVED_USD,
  NOVA_LITE_PRICING,
  NOVA_PRO_PRICING,
  TEXTRACT_COST_PER_PAGE_USD,
  calculateBedrockCallCostUsd,
  calculateCacheSavedUsd,
  calculateEstimatedAiCostUsd,
  calculateTextractCostUsd,
  resolveBedrockModelPricing,
  type DocumentAiCostBreakdown,
} from '../../amplify/functions/shared/costCalculator';

describe('costCalculator', () => {
  describe('resolveBedrockModelPricing', () => {
    it('resuelve Nova Lite y Nova Pro de manera insensible a mayusculas', () => {
      expect(resolveBedrockModelPricing('us.amazon.nova-lite-v1:0')).toEqual(NOVA_LITE_PRICING);
      expect(resolveBedrockModelPricing('US.AMAZON.NOVA-LITE-V1:0')).toEqual(NOVA_LITE_PRICING);
      expect(resolveBedrockModelPricing('us.amazon.nova-pro-v1:0')).toEqual(NOVA_PRO_PRICING);
      expect(resolveBedrockModelPricing('US.AMAZON.NOVA-PRO-V1:0')).toEqual(NOVA_PRO_PRICING);
    });

    it('aplica fallback conservador a Nova Pro para modelos desconocidos', () => {
      expect(resolveBedrockModelPricing('amazon.titan-text-express-v1')).toEqual(NOVA_PRO_PRICING);
      expect(resolveBedrockModelPricing('')).toEqual(NOVA_PRO_PRICING);
    });
  });

  describe('calculateBedrockCallCostUsd', () => {
    it('calcula costo exacto por tokens en Nova Lite y Nova Pro a 6 decimales', () => {
      expect(
        calculateBedrockCallCostUsd({
          modelId: 'us.amazon.nova-lite-v1:0',
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
        }),
      ).toBe(0.3);

      expect(
        calculateBedrockCallCostUsd({
          modelId: 'us.amazon.nova-lite-v1:0',
          inputTokens: 400,
          outputTokens: 150,
        }),
      ).toBe(0.00006);

      expect(
        calculateBedrockCallCostUsd({
          modelId: 'us.amazon.nova-pro-v1:0',
          inputTokens: 1_234,
          outputTokens: 567,
        }),
      ).toBe(0.002802);
    });

    it('sanea tokens negativos, NaN, Infinity y undefined como 0', () => {
      expect(
        calculateBedrockCallCostUsd({
          modelId: 'us.amazon.nova-pro-v1:0',
          inputTokens: -500,
          outputTokens: Number.NaN,
        }),
      ).toBe(0);

      expect(
        calculateBedrockCallCostUsd({
          modelId: 'us.amazon.nova-lite-v1:0',
          inputTokens: Number.POSITIVE_INFINITY,
          outputTokens: undefined,
        }),
      ).toBe(0);
    });
  });

  describe('calculateTextractCostUsd', () => {
    it('calcula tarifa por pagina con default 1 pagina y 0 para NONE', () => {
      expect(TEXTRACT_COST_PER_PAGE_USD).toEqual({
        ANALYZE_EXPENSE: 0.01,
        DETECT_DOCUMENT_TEXT: 0.0015,
        NONE: 0,
      });

      expect(calculateTextractCostUsd('NONE', 5)).toBe(0);
      expect(calculateTextractCostUsd('ANALYZE_EXPENSE')).toBe(0.01);
      expect(calculateTextractCostUsd('ANALYZE_EXPENSE', 3)).toBe(0.03);
      expect(calculateTextractCostUsd('DETECT_DOCUMENT_TEXT')).toBe(0.0015);
      expect(calculateTextractCostUsd('DETECT_DOCUMENT_TEXT', 4)).toBe(0.006);
    });

    it('sanea paginas negativas o no finitas a 0', () => {
      expect(calculateTextractCostUsd('ANALYZE_EXPENSE', -2)).toBe(0);
      expect(calculateTextractCostUsd('ANALYZE_EXPENSE', Number.NaN)).toBe(0);
      expect(calculateTextractCostUsd('DETECT_DOCUMENT_TEXT', Number.POSITIVE_INFINITY)).toBe(0);
    });
  });

  describe('calculateEstimatedAiCostUsd', () => {
    it('combina Model Routing (Nova Lite + Nova Pro) con Textract AnalyzeExpense', () => {
      const breakdown: DocumentAiCostBreakdown = calculateEstimatedAiCostUsd({
        bedrockCalls: [
          {
            modelId: 'us.amazon.nova-lite-v1:0',
            inputTokens: 400,
            outputTokens: 150,
          },
          {
            modelId: 'us.amazon.nova-pro-v1:0',
            inputTokens: 2_500,
            outputTokens: 800,
          },
        ],
        textractOperation: 'ANALYZE_EXPENSE',
        textractPages: 1,
      });

      expect(breakdown).toEqual({
        bedrockCostUsd: 0.00462,
        textractCostUsd: 0.01,
        totalCostUsd: 0.01462,
        totalInputTokens: 2_900,
        totalOutputTokens: 950,
      });
    });

    it('combina fallback multimodal PDF (NONE en Textract) y entradas vacias o invalidas', () => {
      expect(
        calculateEstimatedAiCostUsd({
          bedrockCalls: [
            {
              modelId: 'us.amazon.nova-pro-v1:0',
              inputTokens: 1_500,
              outputTokens: 500,
            },
          ],
          textractOperation: 'NONE',
        }),
      ).toEqual({
        bedrockCostUsd: 0.0028,
        textractCostUsd: 0,
        totalCostUsd: 0.0028,
        totalInputTokens: 1_500,
        totalOutputTokens: 500,
      });

      expect(
        calculateEstimatedAiCostUsd({
          bedrockCalls: [
            {
              modelId: 'unknown-model',
              inputTokens: -10,
              outputTokens: Number.NaN,
            },
          ],
        }),
      ).toEqual({
        bedrockCostUsd: 0,
        textractCostUsd: 0,
        totalCostUsd: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
      });
    });
  });

  describe('calculateCacheSavedUsd', () => {
    it('retorna el ahorro esperado por tipo de documento o valor por defecto', () => {
      expect(CACHE_SAVED_USD_BY_DOCUMENT_TYPE).toEqual({
        INVOICE: 0.012,
        CONTRACT: 0.0035,
      });
      expect(DEFAULT_CACHE_SAVED_USD).toBe(0.012);

      expect(calculateCacheSavedUsd('CONTRACT')).toBe(0.0035);
      expect(calculateCacheSavedUsd('INVOICE')).toBe(0.012);
      expect(calculateCacheSavedUsd(undefined)).toBe(0.012);
      expect(calculateCacheSavedUsd(null)).toBe(0.012);
    });
  });
});
