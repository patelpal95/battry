export const USER_ROLES = {
  ADMIN: 'ADMIN',
  STAFF: 'STAFF',
  DEALER: 'DEALER',
  CUSTOMER: 'CUSTOMER',
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const AUTHENTICATED_ROLES: readonly UserRole[] = [
  USER_ROLES.ADMIN,
  USER_ROLES.STAFF,
  USER_ROLES.DEALER,
];

export interface AuthUserPayload {
  userId: string;
  email: string;
  role: UserRole;
  dealerId?: string | null;
}
