import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { AdminAuthError, requireAdmin } from '@/lib/require-admin';

/** Deletes a user's Firebase Auth account and Firestore profile. Admins only. */
export async function POST(request: Request) {
    try {
        let caller;
        try {
            caller = await requireAdmin(request);
        } catch (authError) {
            if (authError instanceof AdminAuthError) {
                return NextResponse.json({ success: false, error: authError.message }, { status: authError.status });
            }
            throw authError;
        }

        const { userId } = await request.json().catch(() => ({}));

        if (typeof userId !== 'string' || !userId || userId.includes('/')) {
            return NextResponse.json({ success: false, error: 'User ID is required' }, { status: 400 });
        }
        if (userId === caller.uid) {
            return NextResponse.json({ success: false, error: 'You cannot delete your own admin account here.' }, { status: 400 });
        }

        console.log(`--- SECURE USER DELETION TRIGGERED: ${userId} by admin ${caller.uid} ---`);

        if (!adminAuth || !adminDb) {
            console.error('Firebase Admin not initialized. Check environment variables.');
            return NextResponse.json({ success: false, error: 'Internal Server Error: Database not available' }, { status: 500 });
        }

        // 1. Delete from Firebase Auth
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

        // 2. Delete from Firestore
        const userRef = adminDb.collection('users').doc(userId);
        await userRef.collection('private').doc('details').delete();
        await userRef.delete();
        console.log(`Successfully deleted user ${userId} document from Firestore`);

        // 3. INTEGRATION POINT: Send notification email
        // Logic for sending email to deleted user (if email available) can be added here.

        return NextResponse.json({ success: true, message: 'User deleted from Auth and Firestore' });
    } catch (error: any) {
        console.error('Secure Deletion API Error:', error);
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
}
