import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const ServiceNameSchema = z.enum(['database', 'redis', 'aiEngine']);
export const ServiceHealthSchema = z.object({
  status: z.enum(['up', 'down']),
  latencyMs: z.number(),
  error: z.string().optional(),
});

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  version: z.string(),
  port: z.number().int(),
  environment: z.string(),
  runtime: z.string(),
  uptimeSeconds: z.number().int(),
  timestamp: z.string(),
  memory: z.object({
    processRssMB: z.number(),
    heapUsedMB: z.number(),
    heapTotalMB: z.number(),
    systemTotalMB: z.number(),
    systemFreeMB: z.number(),
    systemUsedPercent: z.number(),
  }),
  services: z.record(ServiceNameSchema, ServiceHealthSchema),
});

export type ServiceName = z.infer<typeof ServiceNameSchema>;
export type ServiceHealth = z.infer<typeof ServiceHealthSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export class HealthResponseDto extends createZodDto(HealthResponseSchema) {}
