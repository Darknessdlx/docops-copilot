import { defineFunction } from '@aws-amplify/backend';

export const processDocument = defineFunction({
  name: 'process-document',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 120,
  memoryMB: 512,
  resourceGroupName: 'data',
  logging: {
    format: 'json',
    level: 'info',
    retention: '2 weeks',
  },
  environment: {
    BEDROCK_FAST_MODEL_ID: process.env.BEDROCK_FAST_MODEL_ID?.trim() || 'us.amazon.nova-lite-v1:0',
    BEDROCK_REASONING_MODEL_ID: process.env.BEDROCK_REASONING_MODEL_ID?.trim() || 'us.amazon.nova-pro-v1:0',
  },
});
