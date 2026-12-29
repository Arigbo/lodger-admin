import { deleteField, doc, getDoc, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";

/**
 * Users' private details live in `users/{uid}/private/details` (see the main
 * Lodger app's firestore.rules): email, phone, legal name, Stripe payout
 * fields, the `banned` flag and bookmarks. The public profile `users/{uid}`
 * no longer holds them. Admins can read and write both.
 */
export type PrivateUserDetails = {
  email?: string;
  phone?: string;
  legalName?: string;
  stripeAccountId?: string;
  stripeDetailsSubmitted?: boolean;
  banned?: boolean;
  bookmarkedPropertyIds?: string[];
};

export function privateDetailsRef(uid: string) {
  return doc(db, "users", uid, "private", "details");
}

/** Reads one user's private details. */
export async function getPrivateDetails(uid: string): Promise<PrivateUserDetails> {
  const snap = await getDoc(privateDetailsRef(uid));
  return (snap.data() as PrivateUserDetails | undefined) ?? {};
}

/**
 * Adds each user's private details to their profile. Values in the private
 * document win; anything still on a not-yet-migrated public profile is kept
 * as a fallback.
 */
export async function withPrivateDetails<T extends { id: string }>(
  users: T[],
): Promise<(T & PrivateUserDetails)[]> {
  const details = await Promise.all(
    users.map((u) => getPrivateDetails(u.id).catch(() => ({}) as PrivateUserDetails)),
  );
  return users.map((u, i) => {
    const merged: Record<string, unknown> = { ...u };
    for (const [key, value] of Object.entries(details[i])) {
      if (value !== undefined) merged[key] = value;
    }
    return merged as T & PrivateUserDetails;
  });
}

/**
 * Bans or unbans a user. The flag goes in the private details (the app reads
 * it there); any copy left on the public profile is removed.
 */
export async function setUserBanned(uid: string, banned: boolean) {
  const batch = writeBatch(db);
  batch.set(privateDetailsRef(uid), { banned }, { merge: true });
  batch.update(doc(db, "users", uid), { banned: deleteField() });
  await batch.commit();
}
