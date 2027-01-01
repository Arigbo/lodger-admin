import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { jsonError, requireAdmin } from '@/lib/require-admin';
import { isDocId, notifyUser, refreshMainSite } from '@/lib/review-server';

export const dynamic = 'force-dynamic';

/**
 * Review queue decision on a listing (docs/listing-verification.md).
 * Body: { propertyId, action: 'approve' | 'reject', reason? }.
 * - approve: the listing goes live and students whose home alert matches it
 *   are notified (through the main site).
 * - reject: it is hidden with the reason, which the landlord sees on their
 *   listing; after they fix it and save, it comes back to this queue.
 * The landlord gets an in-app notification either way.
 */
export async function POST(request: Request) {
  const { caller, response } = await requireAdmin(request);
  if (response) return response;
  const db = adminDb!;

  const { propertyId, action, reason } = await request.json().catch(() => ({}));
  if (!isDocId(propertyId)) return jsonError('propertyId is required', 400);
  if (action !== 'approve' && action !== 'reject') return jsonError('action must be approve or reject', 400);
  const why = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
  if (action === 'reject' && why.length < 5) return jsonError('Give the landlord a reason they can act on', 400);

  const ref = db.collection('properties').doc(propertyId);
  const snap = await ref.get();
  if (!snap.exists) return jsonError('Listing not found', 404);
  const property = snap.data() as { title?: string; landlordId: string; verification?: Record<string, unknown> };

  const now = new Date().toISOString();
  const status = action === 'approve' ? 'live' : 'rejected';
  await ref.update({
    moderationStatus: status,
    verification: {
      ...(property.verification ?? {}),
      decidedBy: 'admin',
      decidedAt: now,
      reasons: action === 'approve' ? [] : [why],
    },
  });
  await db
    .collection('listingChecks')
    .doc(propertyId)
    .set({ status, reviewedBy: { uid: caller.uid, email: caller.email ?? null, at: now, action, reason: why || null } }, { merge: true });

  const title = property.title || 'Your listing';
  await notifyUser(
    db,
    property.landlordId,
    action === 'approve'
      ? { title: 'Your listing is live', message: `"${title}" was checked and students can now see it.`, type: 'success', link: `/landlord/properties/${propertyId}` }
      : { title: 'Your listing needs changes', message: `"${title}": ${why} Fix it and save the listing to send it back for checking.`, type: 'warning', link: `/landlord/properties/${propertyId}/edit` },
  );

  const refreshed = await refreshMainSite({ propertyId, live: action === 'approve' });
  return NextResponse.json({ success: true, status, refreshed });
}
