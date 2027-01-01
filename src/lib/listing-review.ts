/**
 * Shared names for the listing review queue and landlord verification. They
 * mirror the main Lodger app (src/lib/listing-moderation.ts,
 * src/lib/listing-reports.ts, src/lib/landlord-verification.ts and
 * docs/listing-verification.md): keep them in sync.
 */
export type ModerationStatus = 'live' | 'in_review' | 'rejected';
export type CheckOutcome = 'pass' | 'review' | 'fail' | 'not_run';

export type CheckResult = {
  id: string;
  label: string;
  outcome: CheckOutcome;
  reason: string;
  detail?: Record<string, unknown>;
};

export type ReviewListing = {
  id: string;
  title: string;
  description?: string;
  price: number;
  currency?: string;
  rentPeriod?: 'month' | 'year';
  landlordId: string;
  images?: string[];
  videos?: string[];
  location?: { address?: string; city?: string; state?: string; school?: string; lat?: number | null; lng?: number | null };
  moderationStatus?: ModerationStatus;
  verification?: {
    reasons?: string[];
    decidedBy?: 'checks' | 'admin';
    checkedAt?: string;
    photoCheck?: 'run' | 'not_run';
    /** Only when the listing has videos (checked from a few frames of each). */
    videoCheck?: 'run' | 'not_run';
  };
  createdAt?: string;
  updatedAt?: string;
};

export const REPORT_REASON_LABELS: Record<string, string> = {
  fake: 'Fake listing',
  already_let: 'Already let',
  money_before_viewing: 'Asked for money before viewing',
  wrong_photos: 'Wrong photos',
  other: 'Other',
};

export type ListingReport = {
  id: string;
  propertyId: string;
  propertyTitle: string;
  landlordId: string;
  reporterId: string;
  reason: string;
  note: string;
  source: 'listing' | 'chat';
  status: 'pending' | 'dismissed' | 'upheld';
  createdAt: string;
};

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  utility_bill: 'Utility bill for the property',
  ownership: 'Ownership paper',
  tenancy: 'Tenancy or management agreement',
  caretaker_letter: "Caretaker's authority letter from the owner",
};

export type PrivateFile = { publicId: string; resourceType: 'image' | 'raw'; format: string };

export type VerificationRequest = {
  id: string;
  userId: string;
  userName: string;
  documentType: string;
  document: PrivateFile | null;
  propertyPhoto: PrivateFile | null;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt?: string;
  reason?: string;
};
