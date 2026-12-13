import { defineFunction } from '@aws-amplify/backend';

export const copilotChat = defineFunction({
  name: 'copilot-chat',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 60,
  memoryMB: 512,
  resourceGroupName: 'data',
  logging: {
    format: 'json',
    level: 'info',
    retention: '2 weeks',
  },
  environment: {
    BEDROCK_REASONING_MODEL_ID: process.env.BEDROCK_REASONING_MODEL_ID?.trim() || 'us.amazon.nova-pro-v1:0',
  },
});
