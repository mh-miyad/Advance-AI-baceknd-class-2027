import { Injectable } from '@nestjs/common';
import * as os from 'node:os';

import { InjectConnection } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import {
  HealthResponse,
  HealthResponseSchema,
  ServiceHealth,
  ServiceName,
} from './ZodTypes/health.schema.js';
import { MemoryHealth, OverallStatus } from './types/health.types.js';
@Injectable()
export class AppService {
  constructor(
    @InjectConnection() private readonly mongoConnection: Connection,
  ) {}
  async getHealth(): Promise<HealthResponse> {
    const services = await this.checkAllServices();
    const status = this.resolveOverallStatus(services);
    const versions = process.versions as Record<string, string | undefined>;

    return HealthResponseSchema.parse({
      status,
      version: process.env.npm_package_version ?? '1.0.0',
      port: Number(process.env.PORT ?? 4000),
      environment: process.env.NODE_ENV ?? 'development',
      runtime: versions.bun ? `bun ${versions.bun}` : `node ${process.version}`,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      memory: this.getMemoryUsage(),
      services,
    });
  }

  private getMemoryUsage(): MemoryHealth {
    const mem = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;

    const toMB = (bytes: number): number =>
      Number((bytes / 1024 / 1024).toFixed(2));

    return {
      processRssMB: toMB(mem.rss),
      heapUsedMB: toMB(mem.heapUsed),
      heapTotalMB: toMB(mem.heapTotal),
      systemTotalMB: toMB(totalMem),
      systemFreeMB: toMB(freeMem),
      systemUsedPercent: Number(((usedMem / totalMem) * 100).toFixed(1)),
    };
  }

  private async checkAllServices(): Promise<
    Record<ServiceName, ServiceHealth>
  > {
    const [database, redis, aiEngine] = await Promise.all([
      this.probeService(async () => {
        if (!this.mongoConnection.db) {
          throw new Error('MongoDB connection not initialized');
        }
        await this.mongoConnection.db.admin().ping();
      }),
      this.probeService(async () => true),
      this.probeService(async () => true),
    ]);
    return { database, redis, aiEngine };
  }

  private async probeService(
    checkFn: () => Promise<unknown>,
  ): Promise<ServiceHealth> {
    const start = performance.now();
    try {
      await checkFn();
      return {
        status: 'up',
        latencyMs: Number((performance.now() - start).toFixed(2)),
      };
    } catch (err: unknown) {
      return {
        status: 'down',
        latencyMs: Number((performance.now() - start).toFixed(2)),
        error: err instanceof Error ? err.message : 'Service unreachable',
      };
    }
  }

  private resolveOverallStatus(
    services: Record<ServiceName, ServiceHealth>,
  ): OverallStatus {
    const states = Object.values(services).map((s) => s.status);
    if (states.every((s) => s === 'up')) return 'ok';
    if (states.every((s) => s === 'down')) return 'down';
    return 'degraded';
  }
}
