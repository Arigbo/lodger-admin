import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { PrivateFile } from '@/lib/listing-review';

/**
 * Server-side helpers for the review queue (admin API routes only): in-app
 * notifications in the main app's shape, refreshing the main site's listing
 * pages, and Cloudinary private files for landlord verification.
 */

/** Writes an in-app notification exactly as the main app does (notifications collection). */
export async function notifyUser(
  db: Firestore,
  userId: string,
  { title, message, type, link }: { title: string; message: string; type: 'info' | 'success' | 'warning' | 'error'; link: string },
) {
  await db.collection('notifications').add({ userId, title, message, type, read: false, createdAt: new Date().toISOString(), link });
}

/**
 * Asks the main site to refresh its public listing pages now (and, for a
 * listing that just went live, send home alerts), via
 * POST {MAIN_SITE_URL}/api/properties/moderation-refresh with the shared
 * LISTING_REFRESH_SECRET. Best effort: without it the public pages catch up
 * within 15 minutes on their own. Returns whether the refresh happened.
 */
export async function refreshMainSite(body: { propertyId?: string; live?: boolean }): Promise<boolean> {
  const base = process.env.MAIN_SITE_URL;
  const secret = process.env.LISTING_REFRESH_SECRET;
  if (!base || !secret) {
    console.warn('MAIN_SITE_URL or LISTING_REFRESH_SECRET is not set: public listing pages will refresh on their own within 15 minutes.');
    return false;
  }
  try {
    const response = await fetch(new URL('/api/properties/moderation-refresh', base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-lodger-admin-secret': secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) console.error('Main site refresh failed:', response.status, await response.text().catch(() => ''));
    return response.ok;
  } catch (error) {
    console.error('Main site refresh failed:', error);
    return false;
  }
}

function cloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) throw new Error('Cloudinary is not configured (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).');
  return { cloudName, apiKey, apiSecret };
}

function sign(params: Record<string, string | number>, apiSecret: string) {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1').update(toSign + apiSecret).digest('hex');
}

/** True if the file sits in the landlord's own private verification folder. */
export function isLandlordFile(file: PrivateFile | null | undefined, userId: string): file is PrivateFile {
  return !!file && typeof file.publicId === 'string' && file.publicId.startsWith(`lodger/verification/${userId}/`) && !file.publicId.includes('..');
}

/** A download link for a private file that stops working after `seconds` (Cloudinary private_download_url). */
export function privateDownloadUrl(file: PrivateFile, seconds = 600): string {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { public_id: file.publicId, format: file.format, type: 'private', timestamp, expires_at: timestamp + seconds };
  const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), api_key: apiKey, signature: sign(params, apiSecret) });
  return `https://api.cloudinary.com/v1_1/${cloudName}/${file.resourceType}/download?${query}`;
}

/** Permanently deletes a private file (and its cached copies). */
export async function deletePrivateFile(file: PrivateFile): Promise<boolean> {
  const { cloudName, apiKey, apiSecret } = cloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { public_id: file.publicId, type: 'private', invalidate: 'true', timestamp };
  const body = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), api_key: apiKey, signature: sign(params, apiSecret) });
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/${file.resourceType}/destroy`, { method: 'POST', body });
  const data = (await response.json().catch(() => ({}))) as { result?: string };
  return response.ok && (data.result === 'ok' || data.result === 'not found');
}

/** Firestore ids we accept from the browser. */
export const isDocId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
