export interface FirebaseTokenPayload {
  sub: string;
  uid: string;
  email?: string;
  emailVerified: boolean;
  authTime: number;
  databaseUserId: string;
  roles: string[];
  permissions: string[];
}
