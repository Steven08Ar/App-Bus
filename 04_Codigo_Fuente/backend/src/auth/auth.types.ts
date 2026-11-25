export const ROLES = ['USUARIO', 'ADMIN', 'BUS'] as const;
export type Role = (typeof ROLES)[number];

export interface AccessTokenPayload {
  sub: string;
  role: Role;
}

export interface AuthenticatedUser {
  userId: string;
  role: Role;
  email: string;
  name: string;
}
