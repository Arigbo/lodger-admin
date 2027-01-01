import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { jsonError, requireAdmin } from '@/lib/require-admin';
import type { VerificationRequest } from '@/lib/listing-review';
import { isDocId, isLandlordFile, privateDownloadUrl } from '@/lib/review-server';

export const dynamic = 'force-dynamic';

/** Short-lived (10 minute) download links for a pending verification request's private files. */
export async function POST(request: Request) {
  const { response } = await requireAdmin(request);
  if (response) return response;
  const db = adminDb!;

  const { requestId } = await request.json().catch(() => ({}));
  if (!isDocId(requestId)) return jsonError('requestId is required', 400);
  const snap = await db.collection('verificationRequests').doc(requestId).get();
  if (!snap.exists) return jsonError('Request not found', 404);
  const record = snap.data() as VerificationRequest;
  if (record.status !== 'pending') return jsonError('The files are deleted once a request is decided', 410);

  try {
    return NextResponse.json({
      success: true,
      expiresInSeconds: 600,
      document: isLandlordFile(record.document, record.userId) ? { url: privateDownloadUrl(record.document), format: record.document.format } : null,
      propertyPhoto: isLandlordFile(record.propertyPhoto, record.userId) ? { url: privateDownloadUrl(record.propertyPhoto), format: record.propertyPhoto.format } : null,
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Could not create the links', 500);
  }
}
