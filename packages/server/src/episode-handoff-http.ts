import { Body, Controller, Get, Inject, Module, Param, Post, Query, Req, type DynamicModule } from '@nestjs/common';
import { z } from 'zod';
import {
  EPISODE_APPROVAL_SUBMISSION_BYTES,
  EpisodeApprovalServiceReceiptSchema,
  EpisodeApprovalSubmissionCommandSchema,
} from '@camery/ir/episode-approval-record';
import {
  EpisodeDeliveryServiceReceiptSchema,
  EpisodeDeliverySubmissionCommandSchema,
} from '@camery/ir/episode-delivery';
import { RequireAccess, type AuthRequest } from './policy.js';
import { ProjectApplicationError } from './projects/intent-contracts.js';
import { captureProjectCommand } from './projects/project-command-data.js';
import { EpisodeApprovalApplication, type EpisodeApprovalStorePort } from './episode-approval-application.js';
import { EpisodeDeliveryApplication, type EpisodeDeliveryStorePort } from './episode-delivery-application.js';
import { createAccessApprovalAuthorizer, createAccessDeliveryAuthorizer } from './episode-handoff-store.js';

const OPTIONS = Symbol('camery.episode-handoff.options');
const RequestKeySchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);

export interface EpisodeHandoffOptions {
  readonly tenantId: string;
  readonly approvals: EpisodeApprovalStorePort;
  readonly deliveries: EpisodeDeliveryStorePort;
}

function assertIdempotencyKey(request: AuthRequest, expectedKey: string, label: string): void {
  const count = request.raw.rawHeaders.filter(
    (name, index) => index % 2 === 0 && name.toLowerCase() === 'idempotency-key',
  ).length;
  if (count !== 1 || request.headers['idempotency-key'] !== expectedKey) {
    throw new ProjectApplicationError('INVALID_INPUT', label);
  }
}

async function envelope<S extends z.ZodType>(schema: S, result: Promise<unknown>, requestId: string, bytes: number) {
  const data = await result;
  try {
    return captureProjectCommand(
      z.strictObject({ data: schema, requestId: z.string().min(1).max(128) }),
      { data, requestId },
      'episode handoff HTTP response',
      bytes,
    );
  } catch {
    throw new ProjectApplicationError('STORAGE_FAILED', 'episode handoff HTTP response');
  }
}

@Controller('api/v1/projects/:projectId')
class EpisodeHandoffController {
  constructor(@Inject(OPTIONS) private readonly options: EpisodeHandoffOptions) {}

  @Post('episode-approvals/submit')
  @RequireAccess('candidate:review')
  submitApproval(@Req() request: AuthRequest, @Param('projectId') projectId: string, @Body() body: unknown) {
    const command = captureProjectCommand(
      EpisodeApprovalSubmissionCommandSchema,
      body,
      'episode approval HTTP command',
      EPISODE_APPROVAL_SUBMISSION_BYTES,
    );
    assertIdempotencyKey(request, command.requestKey, 'episode approval idempotency key');
    const application = new EpisodeApprovalApplication(
      createAccessApprovalAuthorizer(request.principal),
      this.options.approvals,
    );
    const scope = {
      tenantId: this.options.tenantId,
      projectId,
      authorId: request.principal.userId,
    };
    return envelope(
      EpisodeApprovalServiceReceiptSchema,
      application.submit({ scope, command }),
      request.id,
      32768,
    );
  }

  @Get('episode-approvals/receipts/:requestKey')
  @RequireAccess('project:read')
  async readApprovalReceipt(
    @Req() request: AuthRequest,
    @Param('projectId') projectId: string,
    @Param('requestKey') rawRequestKey: string,
    @Query() query: unknown,
  ) {
    captureProjectCommand(z.strictObject({}), query, 'episode approval receipt empty query', 1024);
    const requestKey = captureProjectCommand(RequestKeySchema, rawRequestKey, 'episode approval requestKey', 256);
    const scope = {
      tenantId: this.options.tenantId,
      projectId,
      authorId: request.principal.userId,
    };
    const receipt = await this.options.approvals.read(scope, requestKey);
    if (!receipt) throw new ProjectApplicationError('NOT_FOUND', 'episode approval receipt');
    return envelope(EpisodeApprovalServiceReceiptSchema, Promise.resolve(receipt), request.id, 32768);
  }

  @Post('episode-deliveries/submit')
  @RequireAccess('candidate:review')
  submitDelivery(@Req() request: AuthRequest, @Param('projectId') projectId: string, @Body() body: unknown) {
    const command = captureProjectCommand(
      EpisodeDeliverySubmissionCommandSchema,
      body,
      'episode delivery HTTP command',
      1_048_576,
    );
    assertIdempotencyKey(request, command.requestKey, 'episode delivery idempotency key');
    const application = new EpisodeDeliveryApplication(
      createAccessDeliveryAuthorizer(request.principal),
      this.options.deliveries,
    );
    const scope = {
      tenantId: this.options.tenantId,
      projectId,
      authorId: request.principal.userId,
    };
    return envelope(
      EpisodeDeliveryServiceReceiptSchema,
      application.submit({ scope, command }),
      request.id,
      32768,
    );
  }

  @Get('episode-deliveries/receipts/:requestKey')
  @RequireAccess('project:read')
  async readDeliveryReceipt(
    @Req() request: AuthRequest,
    @Param('projectId') projectId: string,
    @Param('requestKey') rawRequestKey: string,
    @Query() query: unknown,
  ) {
    captureProjectCommand(z.strictObject({}), query, 'episode delivery receipt empty query', 1024);
    const requestKey = captureProjectCommand(RequestKeySchema, rawRequestKey, 'episode delivery requestKey', 256);
    const scope = {
      tenantId: this.options.tenantId,
      projectId,
      authorId: request.principal.userId,
    };
    const receipt = await this.options.deliveries.read(scope, requestKey);
    if (!receipt) throw new ProjectApplicationError('NOT_FOUND', 'episode delivery receipt');
    return envelope(EpisodeDeliveryServiceReceiptSchema, Promise.resolve(receipt), request.id, 32768);
  }
}

@Module({})
export class EpisodeHandoffModule {
  static register(options: EpisodeHandoffOptions): DynamicModule {
    return {
      module: EpisodeHandoffModule,
      controllers: [EpisodeHandoffController],
      providers: [{ provide: OPTIONS, useValue: options }],
    };
  }
}
