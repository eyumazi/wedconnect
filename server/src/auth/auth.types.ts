export interface FirebaseTokenPayload {
  sub: string;
  uid: string;
  email?: string;
  emailVerified: boolean;
  databaseUserId: string;
  roles: string[];
  permissions: string[];
}
