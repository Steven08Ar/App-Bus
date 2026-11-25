import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AccessTokenService } from '../auth/access-token.service';
import { AppWsGateway } from './ws.gateway';

@Module({
  imports: [JwtModule.register({})],
  providers: [AccessTokenService, AppWsGateway],
  exports: [AppWsGateway, AccessTokenService],
})
export class WsModule {}
