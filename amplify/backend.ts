import { defineBackend } from '@aws-amplify/backend';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import { auth } from './auth/resource';
import { storage } from './storage/resource';
import { data } from './data/resource';
import { processDocument } from './functions/process-document/resource';
import { copilotChat } from './functions/copilot-chat/resource';
import { approvalAction } from './functions/approval-action/resource';
import { resetWorkspace } from './functions/reset-workspace/resource';

const backend = defineBackend({
  auth,
  storage,
  data,
  processDocument,
  copilotChat,
  approvalAction,
  resetWorkspace,
});

// Stack dedicado de alertas SNS para mantener un DAG sin ciclos entre stacks.
const alertsStack = backend.createStack('docops-alerts');
const alertsTopic = new sns.Topic(alertsStack, 'DocOpsAlertsTopic', {
  displayName: 'DocOps Copilot Alertas Financieras y Contractuales',
});

const alertEmail = process.env.ALERT_EMAIL?.trim();
if (alertEmail) {
  alertsTopic.addSubscription(new subscriptions.EmailSubscription(alertEmail));
}

// Habilitar EventBridge en S3 evita triggers directos en defineStorage que causarian ciclos con data.
backend.storage.resources.cfnResources.cfnBucket.notificationConfiguration = {
  eventBridgeConfiguration: {
    eventBridgeEnabled: true,
  },
};

// Incluye foundation-model e inference-profile para soportar perfiles de inferencia cross-region de Nova.
const bedrockPolicy = new PolicyStatement({
  actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
  resources: [
    'arn:aws:bedrock:*::foundation-model/*',
    'arn:aws:bedrock:*:*:inference-profile/*',
  ],
});

const snsPolicy = new PolicyStatement({
  actions: ['sns:Publish'],
  resources: [alertsTopic.topicArn],
});

const processLambda = backend.processDocument.resources.lambda;
processLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['s3:GetObject'],
    resources: [`${backend.storage.resources.bucket.bucketArn}/documents/*`],
  }),
);
processLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['textract:AnalyzeExpense', 'textract:DetectDocumentText'],
    resources: ['*'],
  }),
);
processLambda.addToRolePolicy(bedrockPolicy);
processLambda.addToRolePolicy(snsPolicy);
backend.processDocument.addEnvironment('ALERT_TOPIC_ARN', alertsTopic.topicArn);

backend.copilotChat.resources.lambda.addToRolePolicy(bedrockPolicy);

backend.approvalAction.resources.lambda.addToRolePolicy(snsPolicy);
backend.approvalAction.addEnvironment('ALERT_TOPIC_ARN', alertsTopic.topicArn);

const resetLambda = backend.resetWorkspace.resources.lambda;
resetLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['s3:ListBucket'],
    resources: [backend.storage.resources.bucket.bucketArn],
    conditions: {
      StringLike: {
        's3:prefix': ['documents/*'],
      },
    },
  }),
);
resetLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['s3:DeleteObject'],
    resources: [`${backend.storage.resources.bucket.bucketArn}/documents/*`],
  }),
);
backend.resetWorkspace.addEnvironment(
  'DOCUMENTS_BUCKET_NAME',
  backend.storage.resources.bucket.bucketName,
);

// Stack dedicado para la regla EventBridge S3 -> Lambda (depende de storage y data en un solo sentido).
const eventsStack = backend.createStack('docops-events');
new events.Rule(eventsStack, 'DocOpsS3UploadRule', {
  eventPattern: {
    source: ['aws.s3'],
    detailType: ['Object Created'],
    detail: {
      bucket: {
        name: [backend.storage.resources.bucket.bucketName],
      },
      object: {
        key: [{ prefix: 'documents/' }],
      },
    },
  },
  targets: [new targets.LambdaFunction(processLambda)],
});
