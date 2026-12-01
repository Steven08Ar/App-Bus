import { Controller, Get, Header } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { EndpointRateLimit } from '../common/guards/app-throttler.guard';
import { AuthService } from './auth.service';
import { PrivacyPolicyVersionDto } from './dto/auth.dto';

@ApiTags('Privacidad')
@Controller('privacy')
export class PrivacyPolicyController {
  constructor(private readonly authService: AuthService) {}

  @Get('policy-version')
  @Header('Cache-Control', 'no-store')
  @EndpointRateLimit('THROTTLE_POLICY_VERSION_LIMIT', 60_000)
  @ApiOperation({
    summary: 'Consulta la versión vigente de la política antes del registro',
  })
  @ApiOkResponse({ type: PrivacyPolicyVersionDto })
  @ApiTooManyRequestsResponse({
    description: 'Límite de consultas por IP y minuto',
  })
  currentVersion(): PrivacyPolicyVersionDto {
    return {
      currentPrivacyPolicyVersion: this.authService.getPrivacyPolicyVersion(),
    };
  }
}
