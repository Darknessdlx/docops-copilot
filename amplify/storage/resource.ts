import { defineStorage } from '@aws-amplify/backend';

export const storage = defineStorage({
  name: 'docopsDocuments',
  access: (allow) => ({
    'documents/*': [
      allow.groups(['OPERATOR']).to(['read', 'write']),
      allow.groups(['FINANCE_APPROVER']).to(['read', 'write', 'delete']),
    ],
  }),
});
