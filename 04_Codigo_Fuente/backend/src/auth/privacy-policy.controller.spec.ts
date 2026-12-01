import { AuthService } from './auth.service';
import { MeController } from './me.controller';
import { PrivacyPolicyController } from './privacy-policy.controller';

describe('Versión vigente de la política de privacidad', () => {
  it('expone la misma versión en el recurso público y en los consentimientos', async () => {
    const service = {
      getPrivacyPolicyVersion: jest.fn().mockReturnValue('2026-prueba'),
      getConsents: jest.fn().mockResolvedValue([]),
    };
    const auth = service as unknown as AuthService;
    expect(new PrivacyPolicyController(auth).currentVersion()).toEqual({
      currentPrivacyPolicyVersion: '2026-prueba',
    });
    await expect(
      new MeController(auth).getConsents({
        userId: 'ficticio',
        name: 'Persona ficticia',
        email: 'usuario@ejemplo.invalid',
        role: 'USUARIO',
      }),
    ).resolves.toEqual({
      currentPrivacyPolicyVersion: '2026-prueba',
      items: [],
    });
    expect(service.getConsents).toHaveBeenCalledWith('ficticio');
  });
});
