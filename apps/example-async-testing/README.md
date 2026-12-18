# Testing an event-driven flow from its traces

An order goes through four hops: an HTTP API, an SQS queue, a billing worker and
an EventBridge event that invokes a Lambda. The API answers `202` first, so the
tests check the rest of the flow from the spans your services send.

```
test → API → SQS → billing → EventBridge → notifications (Lambda)
```

| Test                | What the test causes           | What the test sees                                     |
| ------------------- | ------------------------------ | ------------------------------------------------------ |
| billed once         | a normal order                 | one message at each hop, and the scenario conforms     |
| lost message        | the API skips the send         | an incomplete trace, listing the one span that arrived |
| slow worker         | billing takes 3 seconds        | one consume, and a pass                                |
| failed attempt      | billing throws the first time  | two consumes for one publish                           |
| duplicate send      | the API sends it twice         | two receipts                                           |
| dropped traceparent | the API sends no trace context | an incomplete trace that points at the missing header  |

## Run it on an emulator

You need `zip` and an AWS emulator with SQS, EventBridge, Lambda and CloudWatch
Logs. Point the AWS SDK at it:

```bash
export AWS_ENDPOINT_URL=http://127.0.0.1:4566
export AWS_REGION=eu-west-1 AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test

pnpm test:emulator
```

The tests run against an `AWS_ENDPOINT_URL` on your machine, and delete the
queue, rule and function they create.

The Lambda logs its spans (`src/stdout-exporter.ts`), and
`tests/local-services.ts` copies them from CloudWatch Logs to the receiver on
your machine.

## Run it on AWS

The same tests run against a CDK stack, where billing is a Lambda too.
`tests/aws/serverless-spy.spec.ts` adds
[serverless-spy](https://serverlessspy.com): it checks the payload at each hop,
and the trace checks which service handled it and how many times.

Use a test account. `deploy:aws` runs when your credentials match
`E2E_ACCOUNT_ID`:

```bash
export AWS_PROFILE=my-test-account
export E2E_ACCOUNT_ID=123456789012

pnpm exec cdk bootstrap  # once per account and region
pnpm deploy:aws          # about two minutes
pnpm test:aws
pnpm destroy:aws
```

After `destroy:aws`, delete the two log groups under `/aws/lambda/` that belong
to serverless-spy's own functions.

Lambda logs reach CloudWatch about every 9 seconds, so
`tests/aws/global-setup.ts` sets `settleMs` to 15 seconds.
