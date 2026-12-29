import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';

// Same rule as isAdmin() in the main app's firestore.rules and the check in
// /api/delete-user: a doc in admin_users/{uid}, or the main admin address once
// its email is verified (anyone can create an unverified account with any address).
export const MAIN_ADMIN_EMAIL = 'admin@lodger.com';

export async function isAdminUser(user: User): Promise<boolean> {
    if (user.email === MAIN_ADMIN_EMAIL && user.emailVerified) return true;
    try {
        // The rules let a signed-in user get their own admin_users doc.
        return (await getDoc(doc(db, 'admin_users', user.uid))).exists();
    } catch (err) {
        console.error('Admin check failed:', err);
        return false;
    }
}
