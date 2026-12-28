import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

/** Same admin test as the Lodger app's firestore.rules `isAdmin()`. */
const ADMIN_EMAIL = 'admin@lodger.com';

export class AdminAuthError extends Error {
  constructor(public readonly status: 401 | 403 | 500, message: string) {
    super(message);
  }
}

/**
 * Verifies the `Authorization: Bearer <Firebase ID token>` header and checks
 * that the caller is an admin: they have an admin_users/{uid} document or
 * sign in as admin@lodger.com. Throws AdminAuthError otherwise.
 */
export async function requireAdmin(request: Request): Promise<DecodedIdToken> {
  if (!adminAuth || !adminDb) {
    throw new AdminAuthError(500, 'Internal Server Error: Firebase Admin is not configured');
  }

  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new AdminAuthError(401, 'You must be signed in as an admin.');

  let caller: DecodedIdToken;
  try {
    caller = await adminAuth.verifyIdToken(token);
  } catch {
    throw new AdminAuthError(401, 'Your session has expired. Please sign in again.');
  }

  const isAdmin =
    caller.email?.toLowerCase() === ADMIN_EMAIL ||
    (await adminDb.collection('admin_users').doc(caller.uid).get()).exists;
  if (!isAdmin) throw new AdminAuthError(403, 'Only admins can do that.');

  return caller;
}
