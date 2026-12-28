import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

// Same rule as the main app's firestore.rules isAdmin(): a doc in admin_users/{uid},
// or the main admin address, which counts only once verified (anyone can create an
// unverified account with any address).
const MAIN_ADMIN_EMAIL = 'admin@lodger.com';

function jsonError(error: string, status: number) {
    return NextResponse.json({ success: false, error }, { status });
}

export async function POST(request: Request) {
    try {
        // 1. Authenticate the caller with their Firebase ID token.
        const header = request.headers.get('authorization') || '';
        const match = header.match(/^Bearer\s+(.+)$/i);
        if (!match) {
            return jsonError('Missing or malformed Authorization header', 401);
        }

        if (!adminAuth || !adminDb) {
            console.error('Firebase Admin not initialized. Check environment variables.');
            return jsonError('Internal Server Error: Database not available', 500);
        }

        let caller: { uid: string; email?: string; email_verified?: boolean };
        try {
            caller = await adminAuth.verifyIdToken(match[1].trim());
        } catch {
            return jsonError('Invalid or expired ID token', 401);
        }

        // 2. Only admins may delete users.
        const isMainAdmin = caller.email === MAIN_ADMIN_EMAIL && caller.email_verified === true;
        const isListedAdmin = isMainAdmin
            ? false
            : (await adminDb.collection('admin_users').doc(caller.uid).get()).exists;
        if (!isMainAdmin && !isListedAdmin) {
            return jsonError('Forbidden: admin access required', 403);
        }

        const { userId } = await request.json().catch(() => ({}));

        if (!userId || typeof userId !== 'string') {
            return jsonError('User ID is required', 400);
        }

        if (userId === caller.uid) {
            return jsonError('You cannot delete your own admin account', 400);
        }

        console.log(`--- SECURE USER DELETION TRIGGERED: ${userId} by ${caller.uid} ---`);

        // 3. Delete from Firebase Auth
        try {
            await adminAuth.deleteUser(userId);
            console.log(`Successfully deleted user ${userId} from Firebase Auth`);
        } catch (authError: any) {
            // If user doesn't exist in Auth, we might still want to delete the Doc
            if (authError.code !== 'auth/user-not-found') {
                console.error('Error deleting from Auth:', authError);
                throw authError;
            }
        }

        // 4. Delete from Firestore
        const userRef = adminDb.collection('users').doc(userId);
        await userRef.collection('private').doc('details').delete();
        await userRef.delete();
        console.log(`Successfully deleted user ${userId} document from Firestore`);

        // 5. INTEGRATION POINT: Send notification email
        // Logic for sending email to deleted user (if email available) can be added here.

        return NextResponse.json({ success: true, message: 'User deleted from Auth and Firestore' });
    } catch (error: any) {
        console.error('Secure Deletion API Error:', error);
        return jsonError(error.message, 500);
    }
}
