import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.js';
import { setupProtectedDocs } from './guard/docs-gate.js';
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
  });
  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });
  const config = new DocumentBuilder()
    .setTitle('AI-ChatBot-Project')
    .setDescription('Backend API Documentation')
    .setVersion('1.0')
    .build();
  const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, config));
  setupProtectedDocs(app, document);

  const port = Number(process.env.PORT ?? 4000);
  app.enableShutdownHooks();
  await app.listen(port);
  console.log(`Docs (2FA Protected): http://localhost:${port}/docs`);
}
void bootstrap();
