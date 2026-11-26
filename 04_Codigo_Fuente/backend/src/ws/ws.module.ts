import { Global, Module } from '@nestjs/common';
import { AppWsGateway } from './ws.gateway';
import { WsSessionRegistry } from './ws-session.registry';

@Global()
@Module({
  providers: [WsSessionRegistry, AppWsGateway],
  exports: [WsSessionRegistry, AppWsGateway],
})
export class WsModule {}
