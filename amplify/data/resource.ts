import { type ClientSchema, a, defineData } from '@aws-amplify/backend';
import { processDocument } from '../functions/process-document/resource';
import { copilotChat } from '../functions/copilot-chat/resource';
import { approvalAction } from '../functions/approval-action/resource';
import { resetWorkspace } from '../functions/reset-workspace/resource';

const schema = a
  .schema({
    ApprovalDecision: a.enum(['APPROVED', 'REJECTED']),

    CopilotCitation: a.customType({
      documentId: a.id().required(),
      title: a.string().required(),
      excerpt: a.string().required(),
    }),

    CopilotResponse: a.customType({
      answer: a.string().required(),
      citations: a.ref('CopilotCitation').array(),
      modelUsed: a.string().required(),
      latencyMs: a.integer().required(),
      inputTokens: a.integer(),
      outputTokens: a.integer(),
      messageId: a.id(),
    }),

    ApprovalResponse: a.customType({
      documentId: a.id().required(),
      status: a.ref('ApprovalDecision').required(),
      reviewedByEmail: a.string().required(),
      reviewComment: a.string().required(),
      reviewedAt: a.datetime().required(),
      auditEventId: a.id(),
    }),

    ResetWorkspaceResponse: a.customType({
      documentsDeleted: a.integer().required(),
      findingsDeleted: a.integer().required(),
      auditEventsDeleted: a.integer().required(),
      copilotMessagesDeleted: a.integer().required(),
      telemetryMetricsDeleted: a.integer().required(),
      s3ObjectsDeleted: a.integer().required(),
      resetByEmail: a.string().required(),
      resetAt: a.datetime().required(),
    }),

    Document: a
      .model({
        title: a.string().required(),
        fileName: a.string().required(),
        s3Key: a.string().required(),
        mimeType: a.string().required(),
        documentType: a.enum(['INVOICE', 'CONTRACT']),
        status: a.enum([
          'UPLOADED',
          'HASH_CHECKING',
          'EXTRACTING_OCR',
          'AUDITING_AI',
          'PENDING_APPROVAL',
          'APPROVED',
          'REJECTED',
          'FLAGGED_DUPLICATE',
          'FAILED',
        ]),
        fileHash: a.string(),
        cacheHit: a.boolean().default(false),
        duplicateOfDocumentId: a.string(),
        vendorName: a.string(),
        vendorNormalized: a.string(),
        currency: a.string().default('USD'),
        totalAmount: a.float(),
        taxAmount: a.float(),
        invoiceNumber: a.string(),
        issueDate: a.string(),
        dueDate: a.string(),
        renewalDate: a.string(),
        contractMonthlyCap: a.float(),
        riskScore: a.integer(),
        riskLevel: a.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
        summary: a.string(),
        extractedJson: a.json(),
        rawTextPreview: a.string(),
        extractionEngine: a.string(),
        modelUsed: a.string(),
        processingMs: a.integer(),
        estimatedAiCostUsd: a.float(),
        uploadedByEmail: a.string(),
        reviewedByEmail: a.string(),
        reviewComment: a.string(),
        reviewedAt: a.datetime(),
        findings: a.hasMany('AuditFinding', 'documentId'),
        auditEvents: a.hasMany('AuditEvent', 'documentId'),
      })
      .secondaryIndexes((index) => [
        index('fileHash').queryField('listDocumentsByFileHash'),
        index('vendorNormalized').queryField('listDocumentsByVendorNormalized'),
      ])
      .authorization((allow) => [
        allow.group('OPERATOR').to(['create', 'read', 'update']),
        allow.group('FINANCE_APPROVER').to(['create', 'read', 'update', 'delete']),
      ]),

    AuditFinding: a
      .model({
        documentId: a.id().required(),
        document: a.belongsTo('Document', 'documentId'),
        category: a.enum([
          'DUPLICATE_INVOICE',
          'CONTRACT_OVERCHARGE',
          'RISKY_CLAUSE',
          'AUTO_RENEWAL',
          'TAX_MISMATCH',
          'MISSING_DATA',
        ]),
        severity: a.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
        title: a.string().required(),
        explanation: a.string().required(),
        evidenceQuote: a.string(),
        estimatedImpactUsd: a.float(),
        relatedContractId: a.string(),
        recommendedAction: a.string(),
      })
      .authorization((allow) => [
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['read']),
      ]),

    AuditEvent: a
      .model({
        documentId: a.id().required(),
        document: a.belongsTo('Document', 'documentId'),
        actorEmail: a.string().required(),
        actorRole: a.string().required(),
        action: a.string().required(),
        details: a.string(),
      })
      .authorization((allow) => [
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['read']),
      ]),

    CopilotMessage: a
      .model({
        sessionId: a.string().required(),
        role: a.enum(['USER', 'ASSISTANT']),
        content: a.string().required(),
        citationsJson: a.json(),
        modelUsed: a.string(),
        latencyMs: a.integer(),
        tokensUsed: a.integer(),
        createdAt: a.datetime(),
      })
      .secondaryIndexes((index) => [
        index('sessionId')
          .sortKeys(['createdAt'])
          .queryField('listCopilotMessagesBySession'),
      ])
      .authorization((allow) => [
        allow.owner(),
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['create', 'read']),
      ]),

    TelemetryMetric: a
      .model({
        operation: a.string().required(),
        modelId: a.string().required(),
        latencyMs: a.integer().required(),
        inputTokens: a.integer().default(0),
        outputTokens: a.integer().default(0),
        estimatedCostUsd: a.float().default(0),
        cacheSavedUsd: a.float().default(0),
      })
      .authorization((allow) => [
        allow.groups(['OPERATOR', 'FINANCE_APPROVER']).to(['read']),
      ]),

    askCopilot: a
      .mutation()
      .arguments({
        sessionId: a.string().required(),
        question: a.string().required(),
        focusDocumentId: a.string(),
      })
      .returns(a.ref('CopilotResponse'))
      .authorization((allow) => [allow.groups(['OPERATOR', 'FINANCE_APPROVER'])])
      .handler(a.handler.function(copilotChat)),

    decideDocumentApproval: a
      .mutation()
      .arguments({
        documentId: a.id().required(),
        decision: a.ref('ApprovalDecision').required(),
        comment: a.string().required(),
      })
      .returns(a.ref('ApprovalResponse'))
      .authorization((allow) => [allow.group('FINANCE_APPROVER')])
      .handler(a.handler.function(approvalAction)),

    resetDemoWorkspace: a
      .mutation()
      .returns(a.ref('ResetWorkspaceResponse'))
      .authorization((allow) => [allow.groups(['OPERATOR', 'FINANCE_APPROVER'])])
      .handler(a.handler.function(resetWorkspace)),
  })
  .authorization((allow) => [
    allow.resource(processDocument),
    allow.resource(copilotChat),
    allow.resource(approvalAction),
    allow.resource(resetWorkspace),
  ]);

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
