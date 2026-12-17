import path from 'node:path';
import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
} from 'aws-cdk-lib';
import { EventBus, Rule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';
import { Runtime } from 'aws-cdk-lib/aws-lambda';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Queue } from 'aws-cdk-lib/aws-sqs';
import type { Construct } from 'constructs';
import { ServerlessSpy } from 'serverless-spy';

/** The order flow on AWS, watched by serverless-spy. For test accounts only. */
export class OrderFlowStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    const service = (name: string, file: string) => {
      const logGroup = new LogGroup(this, `${name}Logs`, {
        retention: RetentionDays.ONE_DAY,
        removalPolicy: RemovalPolicy.DESTROY,
      });
      new CfnOutput(this, `${name}LogGroup`, { value: logGroup.logGroupName });
      return new NodejsFunction(this, name, {
        entry: path.join(import.meta.dirname, '../src', file),
        runtime: Runtime.NODEJS_22_X,
        memorySize: 512,
        timeout: Duration.seconds(10),
        environment: { EVENT_SOURCE: id },
        logGroup,
        bundling: {
          format: OutputFormat.ESM,
          banner:
            "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
        },
      });
    };

    const orders = new Queue(this, 'Orders', {
      visibilityTimeout: Duration.seconds(10),
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const billing = service('Billing', 'billing-lambda.ts');
    billing.addEventSource(new SqsEventSource(orders, { batchSize: 1 }));
    EventBus.grantAllPutEvents(billing);

    new Rule(this, 'OrderSettled', {
      eventPattern: { source: [id] },
      targets: [
        new LambdaFunction(service('Notifications', 'notifications.ts')),
      ],
    });

    new ServerlessSpy(this, 'ServerlessSpy', {
      generateSpyEventsFileLocation: path.join(
        import.meta.dirname,
        'spy-events.ts',
      ),
    }).spy();

    new CfnOutput(this, 'OrdersUrl', { value: orders.queueUrl });
    new CfnOutput(this, 'OrdersName', { value: orders.queueName });
  }
}
