import {
  AdminAddUserToGroupCommand,
  AdminListGroupsForUserCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { PostConfirmationTriggerHandler } from 'aws-lambda';

const cognitoClient = new CognitoIdentityProviderClient({
  region: process.env.AWS_REGION ?? 'us-east-1',
});

const DEFAULT_GROUP_NAME = 'OPERATOR';

function logStructured(
  level: 'INFO' | 'WARN' | 'ERROR',
  payload: Record<string, unknown>,
): void {
  const entry = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    ...payload,
  });

  if (level === 'ERROR') {
    console.error(entry);
    return;
  }

  if (level === 'WARN') {
    console.warn(entry);
    return;
  }

  console.info(entry);
}

/**
 * Assigns newly confirmed Cognito users to the default OPERATOR group unless a group is already present.
 */
export const handler: PostConfirmationTriggerHandler = async (event) => {
  const startedAt = Date.now();

  try {
    if (event.triggerSource !== 'PostConfirmation_ConfirmSignUp') {
      logStructured('INFO', {
        function: 'post-confirmation',
        stage: 'SKIPPED_NON_SIGNUP',
        triggerSource: event.triggerSource,
        latencyMs: Date.now() - startedAt,
      });
      return event;
    }

    const listResult = await cognitoClient.send(
      new AdminListGroupsForUserCommand({
        UserPoolId: event.userPoolId,
        Username: event.userName,
      }),
    );

    const existingGroups = (listResult.Groups ?? [])
      .map((group) => group.GroupName)
      .filter((name): name is string => Boolean(name));

    if (existingGroups.length > 0) {
      logStructured('INFO', {
        function: 'post-confirmation',
        stage: 'GROUP_ALREADY_ASSIGNED',
        existingGroups,
        latencyMs: Date.now() - startedAt,
      });
      return event;
    }

    await cognitoClient.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: event.userPoolId,
        Username: event.userName,
        GroupName: DEFAULT_GROUP_NAME,
      }),
    );

    logStructured('INFO', {
      function: 'post-confirmation',
      stage: 'ASSIGNED_DEFAULT_GROUP',
      groupName: DEFAULT_GROUP_NAME,
      latencyMs: Date.now() - startedAt,
    });

    return event;
  } catch (error: unknown) {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    const errorMessage = error instanceof Error ? error.message : String(error);

    logStructured('ERROR', {
      function: 'post-confirmation',
      stage: 'ERROR',
      triggerSource: event.triggerSource,
      errorName,
      errorMessage,
      latencyMs: Date.now() - startedAt,
    });

    throw error;
  }
};
