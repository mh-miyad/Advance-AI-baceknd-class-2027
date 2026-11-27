import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logger = new Logger('MongoDB');
        const isProd = config.get<string>('NODE_ENV') === 'production';

        return {
          uri: config.getOrThrow<string>('MONGO_URI'),
          maxPoolSize: 10,
          serverSelectionTimeoutMS: 5000,
          autoIndex: !isProd,
          onConnectionCreate: (connection: Connection) => {
            connection.on('connected', () => logger.log('MongoDB connected'));
            connection.on('disconnected', () =>
              logger.warn('MongoDB disconnected'),
            );
            connection.on('reconnected', () =>
              logger.log('MongoDB reconnected'),
            );
            connection.on('error', (err: Error) =>
              logger.error(`MongoDB error: ${err.message}`),
            );
            return connection;
          },
        };
      },
    }),
  ],
  exports: [MongooseModule],
})
export class MongoModule {}
