import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service.js';
import { HealthResponse } from './types/health.types.js';

@ApiTags('System')
@Controller('health')
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({ summary: 'Check API health, RAM, and active services' })
  getHealth(): Promise<HealthResponse> {
    return this.appService.getHealth();
  }
}
