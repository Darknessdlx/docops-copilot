import { defineFunction } from '@aws-amplify/backend';

export const approvalAction = defineFunction({
  name: 'approval-action',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 30,
  memoryMB: 256,
  resourceGroupName: 'data',
  logging: {
    format: 'json',
    level: 'info',
    retention: '2 weeks',
  },
});
