import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { jsonError, requireAdmin } from '@/lib/require-admin';
import { isDocId, notifyUser, refreshMainSite } from '@/lib/review-server';

export const dynamic = 'force-dynamic';

/**
 * Decides a "Report this listing" report.
 * Body: { reportId, action: 'dismiss' | 'uphold', listing?: 'in_review' | 'rejected' | 'keep', reason?, revokeBadge? }.
 * Upholding counts against the landlord (users/{uid}/private/details.upheldReports,
 * which lowers their publish limits from 2 upheld reports), and can hold the
 * listing for review or reject it with a reason, and remove their Verified
 * landlord badge. The reporter is told the outcome; never who reported.
 */
export async function POST(request: Request) {
  const { caller, response } = await requireAdmin(request);
  if (response) return response;
  const db = adminDb!;

  const { reportId, action, listing, reason, revokeBadge } = await request.json().catch(() => ({}));
  if (!isDocId(reportId)) return jsonError('reportId is required', 400);
  if (action !== 'dismiss' && action !== 'uphold') return jsonError('action must be dismiss or uphold', 400);
  const listingAction = listing === 'in_review' || listing === 'rejected' ? listing : 'keep';
  const why = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
  if (action === 'uphold' && listingAction === 'rejected' && why.length < 5) return jsonError('Give the landlord a reason they can act on', 400);

  const reportRef = db.collection('reports').doc(reportId);
  const reportSnap = await reportRef.get();
  if (!reportSnap.exists) return jsonError('Report not found', 404);
  const report = reportSnap.data() as { propertyId: string; landlordId: string; reporterId: string; propertyTitle?: string; status: string };
  if (report.status !== 'pending') return jsonError('This report has already been decided', 409);

  const now = new Date().toISOString();
  await reportRef.update({
    status: action === 'dismiss' ? 'dismissed' : 'upheld',
    decidedAt: now,
    decidedBy: caller.uid,
    decisionNote: why || null,
    listingAction: action === 'uphold' ? listingAction : null,
  });

  let refreshed = false;
  if (action === 'uphold') {
    await db
      .collection('users')
      .doc(report.landlordId)
      .collection('private')
      .doc('details')
      .set({ upheldReports: FieldValue.increment(1) }, { merge: true });

    const propertyRef = db.collection('properties').doc(report.propertyId);
    const propertySnap = await propertyRef.get();
    if (propertySnap.exists && listingAction !== 'keep') {
      const verification = (propertySnap.get('verification') as Record<string, unknown> | undefined) ?? {};
      const reasons = listingAction === 'rejected' ? [why] : ['A report about this listing is being checked.'];
      await propertyRef.update({ moderationStatus: listingAction, verification: { ...verification, decidedBy: 'admin', decidedAt: now, reasons } });
      await db
        .collection('listingChecks')
        .doc(report.propertyId)
        .set({ status: listingAction, reviewedBy: { uid: caller.uid, email: caller.email ?? null, at: now, action: `report:${listingAction}`, reason: why || null } }, { merge: true });
      const title = report.propertyTitle || 'Your listing';
      await notifyUser(
        db,
        report.landlordId,
        listingAction === 'rejected'
          ? { title: 'Your listing was taken down', message: `"${title}": ${why} Fix it and save the listing to send it back for checking.`, type: 'error', link: `/landlord/properties/${report.propertyId}/edit` }
          : { title: 'Your listing is being checked', message: `"${title}" is hidden while we look into a report about it, usually within 24 hours.`, type: 'warning', link: `/landlord/properties/${report.propertyId}` },
      );
    }

    if (revokeBadge === true) {
      const userRef = db.collection('users').doc(report.landlordId);
      await userRef.update({ verifiedLandlord: FieldValue.delete() });
      const listings = await db.collection('properties').where('landlordId', '==', report.landlordId).get();
      const batch = db.batch();
      listings.docs.forEach((d) => batch.update(d.ref, { landlordVerifiedAt: FieldValue.delete() }));
      await batch.commit();
    }
    refreshed = await refreshMainSite({ propertyId: report.propertyId });
  }

  await notifyUser(db, report.reporterId, {
    title: 'Thanks for your report',
    message:
      action === 'uphold'
        ? `We looked into "${report.propertyTitle || 'the listing'}" and took action.`
        : `We looked into "${report.propertyTitle || 'the listing'}" and didn't find a problem. Tell us if anything changes.`,
    type: 'info',
    link: `/properties/${report.propertyId}`,
  });

  return NextResponse.json({ success: true, refreshed });
}
