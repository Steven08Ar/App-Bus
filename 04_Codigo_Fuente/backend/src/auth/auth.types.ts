import { Request } from 'express';

export const ROLES = ['USUARIO', 'ADMIN', 'BUS'] as const;
export type Role = (typeof ROLES)[number];

export const CONSENT_TYPES = ['PRIVACY_POLICY', 'BUS_LOCATION'] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  jti: string;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  userId: string;
  role: Role;
  email: string;
  name: string;
  /** Instante (ms desde época Unix) en que caduca el token de acceso usado. */
  tokenExpiresAt?: number;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserConsentItem {
  id: string;
  consentType: ConsentType;
  version: string;
  acceptedAt: Date;
  revokedAt: Date | null;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}
