import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AccessTokenService } from './access-token.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { MeController } from './me.controller';
import { PrivacyPolicyController } from './privacy-policy.controller';

@Global()
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, MeController, PrivacyPolicyController],
  providers: [AuthService, AccessTokenService, JwtAuthGuard, RolesGuard],
  exports: [AuthService, AccessTokenService, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
