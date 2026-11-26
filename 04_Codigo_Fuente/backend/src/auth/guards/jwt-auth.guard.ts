import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AccessTokenService } from '../access-token.service';
import { AuthenticatedRequest } from '../auth.types';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly accessTokenService: AccessTokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Partial<AuthenticatedRequest>>();
    const authHeader = request.headers?.authorization;
    if (typeof authHeader !== 'string') {
      throw new UnauthorizedException('Falta el token de autenticación');
    }

    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match?.[1]) {
      throw new UnauthorizedException('Formato de autorización inválido');
    }

    request.user = await this.accessTokenService.verifyActiveUser(
      match[1].trim(),
    );
    return true;
  }
}
