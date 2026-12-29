import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

// Same rule as the main app's firestore.rules isAdmin(): a doc in admin_users/{uid},
// or the main admin address, which counts only once verified (anyone can create an
// unverified account with any address).
const MAIN_ADMIN_EMAIL = 'admin@lodger.com';

export interface AdminCaller {
    uid: string;
    email?: string;
    email_verified?: boolean;
}

export function jsonError(error: string, status: number) {
    return NextResponse.json({ success: false, error }, { status });
}

/**
 * Checks that the request carries `Authorization: Bearer <Firebase ID token>` for an admin.
 * Returns the caller, or the response to send: 401 for a missing or invalid token,
 * 403 for a non-admin, 500 if Firebase Admin isn't configured.
 */
export async function requireAdmin(
    request: Request,
): Promise<{ caller: AdminCaller; response?: never } | { caller?: never; response: NextResponse }> {
    const header = request.headers.get('authorization') || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
        return { response: jsonError('Missing or malformed Authorization header', 401) };
    }

    if (!adminAuth || !adminDb) {
        console.error('Firebase Admin not initialized. Check environment variables.');
        return { response: jsonError('Internal Server Error: Database not available', 500) };
    }

    let caller: AdminCaller;
    try {
        caller = await adminAuth.verifyIdToken(match[1].trim());
    } catch {
        return { response: jsonError('Invalid or expired ID token', 401) };
    }

    const isMainAdmin = caller.email === MAIN_ADMIN_EMAIL && caller.email_verified === true;
    const isListedAdmin = isMainAdmin
        ? false
        : (await adminDb.collection('admin_users').doc(caller.uid).get()).exists;
    if (!isMainAdmin && !isListedAdmin) {
        return { response: jsonError('Forbidden: admin access required', 403) };
    }

    return { caller };
}
