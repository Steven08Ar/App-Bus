export type Role = "USUARIO" | "ADMIN" | "BUS";
export type Point = { lat: number; lng: number };
export type LineString = {
  type: "LineString";
  coordinates: [number, number][];
};
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  limit: number;
};
export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};
export type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};
export type Auth = Tokens & { user: User };
export type Route = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  colorHex: string;
  lengthMeters: number;
  stopsCount: number;
  isActive: boolean;
};
export type Stop = {
  id: string;
  code: string;
  name: string;
  addressHint: string | null;
  location: Point;
  isActive: boolean;
};
export type RouteStop = Pick<
  Stop,
  "code" | "name" | "addressHint" | "location"
> & {
  stopId: string;
  sequence: number;
  estimatedOffsetSeconds: number;
  progress?: number;
  distanceFromStartMeters?: number;
};
export type RouteDetail = Omit<Route, "stopsCount"> & {
  geometry: LineString;
  geometrySource?: "ROUTED" | "MANUAL";
  stops: RouteStop[];
};
export type Position = {
  tripId: string;
  busId: string;
  busCode: string;
  routeId: string;
  position: Point;
  snappedPosition: Point | null;
  routeProgress: number | null;
  speedMps: number | null;
  headingDeg: number | null;
  offRoute: boolean;
  lastPositionAt: string;
  stale?: boolean;
  previousStopId?: string | null;
  nextStopId?: string | null;
};
export type Live = { serverTime: string; items: Position[] };
export type Eta = {
  serverTime: string;
  arrivals: {
    tripId: string;
    busCode: string;
    routeName: string;
    etaSeconds: number;
    calculationMethod:
      "POSTGIS_EMA" | "SCHEDULE_FALLBACK" | "DEGRADED_OFF_ROUTE";
  }[];
};
export type Qr = {
  qrToken: string;
  expiresAt: string;
  issuedAt: string;
  ttlSeconds: number;
};
export type Consent = {
  id: string;
  consentType: "PRIVACY_POLICY" | "BUS_LOCATION";
  version: string;
  acceptedAt: string;
  revokedAt: string | null;
};
export type PrivacyPolicyVersion = {
  currentPrivacyPolicyVersion: string;
  busLocationConsentVersion?: string;
};
export type Consents = PrivacyPolicyVersion & {
  items: Consent[];
};
export type Bus = {
  id: string;
  code: string;
  plate: string;
  capacity: number;
  assignedOperatorUserId: string | null;
  isActive: boolean;
};
export type Trip = {
  id: string;
  busCode: string;
  plate: string;
  routeCode: string;
  routeName: string;
  operatorUserId: string | null;
  status: string;
  startedAt: string;
  endedAt: string | null;
  lastPositionAt: string | null;
};
export type Boarding = {
  id: string;
  tripId: string;
  busCode: string;
  routeCode: string;
  passengerUserId: string | null;
  operatorUserId: string | null;
  stopCode: string | null;
  wasOffline: boolean;
  scannedAt: string;
  syncedAt: string;
};
export type PrivacyRequest = {
  id: string;
  userId: string | null;
  requestType: string;
  status: string;
  requestedAt: string;
  completedAt: string | null;
  summary: string | null;
};
export type QrKey = {
  kid: string;
  algorithm: string;
  status: string;
  activatedAt: string;
  verifyUntil: string | null;
  revokedAt: string | null;
};
