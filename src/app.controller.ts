import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service.js';
import { HealthResponse, HealthResponseDto } from './ZodTypes/health.schema.js';

@ApiTags('System')
@Controller('health')
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({ summary: 'System health, RAM & active services' })
  @ApiOkResponse({ type: HealthResponseDto })
  getHealth(): Promise<HealthResponse> {
    return this.appService.getHealth();
  }
}
