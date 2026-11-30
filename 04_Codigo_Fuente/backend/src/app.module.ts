import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminUsersModule } from './admin-users/admin-users.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BoardingsModule } from './boardings/boardings.module';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { validateEnv } from './config/env.validation';
import { DatabaseModule } from './db/database.module';
import { FleetModule } from './fleet/fleet.module';
import { EtaModule } from './eta/eta.module';
import { TelemetryModule } from './telemetry/telemetry.module';
import { HealthModule } from './health/health.module';
import { PrivacyRegistryModule } from './privacy-registry/privacy-registry.module';
import { PrivacyModule } from './privacy/privacy.module';
import { QrModule } from './qr/qr.module';
import { WsModule } from './ws/ws.module';
import { TripsModule } from './trips/trips.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      envFilePath:
        process.env.NODE_ENV === 'test' ? ['.env.test', '.env'] : ['.env'],
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => [
        {
          ttl: configService.getOrThrow<number>('THROTTLE_TTL'),
          limit: configService.getOrThrow<number>('THROTTLE_LIMIT'),
        },
      ],
    }),
    DatabaseModule,
    AuditModule,
    PrivacyRegistryModule,
    WsModule,
    AuthModule,
    AdminUsersModule,
    HealthModule,
    QrModule,
    PrivacyModule,
    BoardingsModule,
    FleetModule,
    TripsModule,
    TelemetryModule,
    EtaModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
  ],
})
export class AppModule {}
