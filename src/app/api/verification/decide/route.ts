import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { jsonError, requireAdmin } from '@/lib/require-admin';
import type { VerificationRequest } from '@/lib/listing-review';
import { deletePrivateFile, isDocId, isLandlordFile, notifyUser, refreshMainSite } from '@/lib/review-server';

export const dynamic = 'force-dynamic';

/**
 * Approves or rejects a landlord verification request.
 * Body: { requestId, action: 'approve' | 'reject', reason? }.
 * Approval sets the server-only users/{uid}.verifiedLandlord = { checkedAt }
 * (the Verified landlord badge) and copies checkedAt onto their listings as
 * landlordVerifiedAt for listing cards. Either way the private files are
 * deleted from Cloudinary and their ids cleared, and the landlord is notified.
 */
export async function POST(request: Request) {
  const { caller, response } = await requireAdmin(request);
  if (response) return response;
  const db = adminDb!;

  const { requestId, action, reason } = await request.json().catch(() => ({}));
  if (!isDocId(requestId)) return jsonError('requestId is required', 400);
  if (action !== 'approve' && action !== 'reject') return jsonError('action must be approve or reject', 400);
  const why = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
  if (action === 'reject' && why.length < 5) return jsonError('Tell the landlord what to send instead', 400);

  const ref = db.collection('verificationRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return jsonError('Request not found', 404);
  const record = snap.data() as VerificationRequest;
  if (record.status !== 'pending') return jsonError('This request has already been decided', 409);

  const now = new Date().toISOString();
  if (action === 'approve') {
    await db.collection('users').doc(record.userId).update({ verifiedLandlord: { checkedAt: now } });
    const listings = await db.collection('properties').where('landlordId', '==', record.userId).get();
    for (let i = 0; i < listings.docs.length; i += 400) {
      const batch = db.batch();
      listings.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, { landlordVerifiedAt: now }));
      await batch.commit();
    }
  }

  // Delete the documents now the decision is made (decision 2: not kept).
  const files = [record.document, record.propertyPhoto].filter((f) => isLandlordFile(f, record.userId));
  const deleted = await Promise.all(files.map((f) => deletePrivateFile(f!).catch(() => false)));
  const allDeleted = deleted.every(Boolean);

  await ref.update({
    status: action === 'approve' ? 'approved' : 'rejected',
    decidedAt: now,
    decidedBy: caller.uid,
    reason: action === 'reject' ? why : null,
    // Keep the ids only if a delete failed, so it can be retried from the Cloudinary console.
    document: allDeleted ? null : record.document,
    propertyPhoto: allDeleted ? null : record.propertyPhoto,
    filesDeleted: allDeleted,
  });

  await notifyUser(
    db,
    record.userId,
    action === 'approve'
      ? { title: "You're a Verified landlord", message: 'We checked your documents. Students now see the Verified landlord badge on your listings and profile.', type: 'success', link: '/landlord/account#verification' }
      : { title: "We couldn't verify you yet", message: `${why} You can send new documents from your settings.`, type: 'warning', link: '/landlord/account#verification' },
  );

  const refreshed = action === 'approve' ? await refreshMainSite({}) : false;
  return NextResponse.json({ success: true, filesDeleted: allDeleted, refreshed });
}
