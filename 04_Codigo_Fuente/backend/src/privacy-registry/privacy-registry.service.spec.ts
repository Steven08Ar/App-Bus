import type { PrivacyContributor } from './privacy-contributor';
import { PrivacyRegistry } from './privacy-registry.service';

const contributor = (key: string): PrivacyContributor => ({
  key,
  exportUserData: () => Promise.resolve([]),
  anonymizeUser: () => Promise.resolve(),
  purgeExpired: () => Promise.resolve(0),
});

describe('PrivacyRegistry', () => {
  it('registra y lista contribuyentes', () => {
    const registry = new PrivacyRegistry();
    registry.register(contributor('boardings'));
    registry.register(contributor('trips'));
    expect(registry.list().map((c) => c.key)).toEqual(['boardings', 'trips']);
  });

  it('rechaza claves duplicadas', () => {
    const registry = new PrivacyRegistry();
    registry.register(contributor('boardings'));
    expect(() => registry.register(contributor('boardings'))).toThrow(
      /boardings/,
    );
  });
});
