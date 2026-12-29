import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { jsonError, requireAdmin } from '@/lib/require-admin';

export async function POST(request: Request) {
    try {
        // 1-2. Only a signed-in admin may delete users.
        const { caller, response } = await requireAdmin(request);
        if (response) return response;
        // requireAdmin has already checked that Firebase Admin is initialized.
        const auth = adminAuth!;
        const db = adminDb!;

        const { userId } = await request.json().catch(() => ({}));

        // A '/' would make doc(userId) point at a different path.
        if (!userId || typeof userId !== 'string' || userId.includes('/')) {
            return jsonError('User ID is required', 400);
        }

        if (userId === caller.uid) {
            return jsonError('You cannot delete your own admin account', 400);
        }

        console.log(`--- SECURE USER DELETION TRIGGERED: ${userId} by ${caller.uid} ---`);

        // 3. Delete from Firebase Auth
        try {
            await auth.deleteUser(userId);
            console.log(`Successfully deleted user ${userId} from Firebase Auth`);
        } catch (authError: any) {
            // If user doesn't exist in Auth, we might still want to delete the Doc
            if (authError.code !== 'auth/user-not-found') {
                console.error('Error deleting from Auth:', authError);
                throw authError;
            }
        }

        // 4. Delete from Firestore
        const userRef = db.collection('users').doc(userId);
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
