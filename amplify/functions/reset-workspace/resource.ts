import { defineFunction } from '@aws-amplify/backend';

export const resetWorkspace = defineFunction({
  name: 'reset-workspace',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 60,
  memoryMB: 256,
  resourceGroupName: 'data',
  logging: {
    format: 'json',
    level: 'info',
    retention: '2 weeks',
  },
});
