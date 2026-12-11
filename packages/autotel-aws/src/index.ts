/**
 * autotel-aws
 *
 * OpenTelemetry instrumentation for AWS services
 *
 * Features:
 * - Lambda handler instrumentation
 * - AWS SDK v3 auto-instrumentation
 * - Service-specific semantic helpers (S3, DynamoDB, SQS, SNS, Kinesis)
 * - X-Ray compatibility layer
 * - Vendor-agnostic (works with any OTLP backend)
 *
 * @example
 * ```typescript
 * import { init } from 'autotel-aws';
 * import { wrapHandler } from 'autotel-aws/lambda';
 * import { instrumentSDK } from 'autotel-aws/sdk';
 *
 * await init({ service: 'my-service', autoDetectResources: true });
 *
 * const s3 = instrumentSDK(new S3Client({}));
 *
 * export const handler = wrapHandler(async (event) => {
 *   await s3.send(new GetObjectCommand({ Bucket: 'my-bucket', Key: 'file.txt' }));
 *   return { statusCode: 200 };
 * });
 * ```
 */

// Re-export types
export type * from './types';
export type * from './config';

// Re-export attribute builders
export * from './attributes';

// Re-export common utilities
export * from './common/error-handlers';
export * from './common/request-builder';
export * from './common/response-builder';
export * from './common/sdk-wrapper';

// Re-export service-specific modules
export * from './lambda';
export * from './sdk';
export * from './s3';
export * from './dynamodb';
export * from './sqs';
export * from './sns';
export * from './kinesis';
export * from './step-functions';
export * from './xray';

type ResourceDetectors = NonNullable<
  import('autotel').AutotelConfig['resourceDetectors']
>;

/**
 * Initialize autotel-aws with AWS resource detection
 *
 * `autoDetectResources` uses `@opentelemetry/resource-detector-aws` in place of
 * autotel's default detectors.
 *
 * @example
 * ```typescript
 * import { init } from 'autotel-aws';
 *
 * await init({ service: 'my-service', autoDetectResources: true });
 * ```
 */
export async function init(
  config: import('./config').AWSInitConfig,
): Promise<void> {
  const { init: autotelInit } = await import('autotel');
  const detect = config.autoDetectResources;

  autotelInit({
    service: config.service,
    endpoint: config.endpoint,
    headers: config.headers,
    resourceAttributes: {
      'cloud.provider': 'aws',
      'cloud.region': config.region || process.env.AWS_REGION || '',
      ...config.resourceAttributes,
    },
    ...(detect && {
      resourceDetectors: await getAWSResourceDetectors(
        detect === true ? {} : detect,
      ),
    }),
  });
}

/**
 * Get AWS resource detectors for EC2, ECS, EKS and Lambda, all on by default.
 * In Lambda, pass `{ ec2: false, ecs: false, eks: false }` to skip the EC2
 * metadata request.
 *
 * Install `@opentelemetry/resource-detector-aws` to use them; without it this
 * warns and returns an empty list.
 *
 * @example
 * ```typescript
 * import { init } from 'autotel';
 * import { getAWSResourceDetectors } from 'autotel-aws';
 *
 * init({
 *   service: 'my-service',
 *   resourceDetectors: await getAWSResourceDetectors(),
 * });
 * ```
 */
export async function getAWSResourceDetectors(
  enabled: import('./config').AWSResourceDetectorConfig = {},
): Promise<ResourceDetectors> {
  try {
    const aws = await import('@opentelemetry/resource-detector-aws');
    return [
      ...(enabled.ec2 === false ? [] : [aws.awsEc2Detector]),
      ...(enabled.ecs === false ? [] : [aws.awsEcsDetector]),
      ...(enabled.eks === false ? [] : [aws.awsEksDetector]),
      ...(enabled.lambda === false ? [] : [aws.awsLambdaDetector]),
    ];
  } catch {
    console.warn(
      '[autotel] AWS resource detection needs @opentelemetry/resource-detector-aws. Install it to add function, task and instance details to your telemetry.',
    );
    return [];
  }
}
