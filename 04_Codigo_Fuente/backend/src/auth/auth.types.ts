import { Request } from 'express';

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

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
