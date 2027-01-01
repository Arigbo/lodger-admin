"use client";

import React, { useCallback, useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { CheckCircle, ExternalLink, Flag, Loader2, RefreshCw, ShieldAlert, XCircle } from "lucide-react";
import { db } from "@/lib/firebase";
import { adminPost } from "@/lib/admin-api";
import { cn } from "@/lib/utils";
import { REPORT_REASON_LABELS, type CheckResult, type ListingReport, type ReviewListing } from "@/lib/listing-review";

const MAIN_SITE = process.env.NEXT_PUBLIC_MAIN_SITE_URL || "https://lodger-ancient.vercel.app";

type ChecksDoc = { checks?: CheckResult[]; tier?: string; photoReview?: string; videoReview?: string | null; reviewedBy?: unknown };
type QueueItem = ReviewListing & { checksDoc: ChecksDoc | null };

const outcomeStyle: Record<string, string> = {
  pass: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20",
  review: "bg-amber-500/10 text-amber-300 border-amber-500/20",
  fail: "bg-red-500/10 text-red-300 border-red-500/20",
  not_run: "bg-white/5 text-white/50 border-white/10",
};

function formatPrice(item: ReviewListing) {
  const amount = new Intl.NumberFormat("en-NG").format(item.price ?? 0);
  return `${item.currency === "NGN" || !item.currency ? "₦" : item.currency + " "}${amount} / ${item.rentPeriod ?? "month"}`;
}

/**
 * Listings held by the automated checks (moderationStatus "in_review"), with
 * every check's result and the photos, and open "Report this listing"
 * reports. Aim: decide each within 24 hours (docs/listing-verification.md).
 */
export default function ReviewQueuePage() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [reports, setReports] = useState<ListingReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [held, open] = await Promise.all([
        getDocs(query(collection(db, "properties"), where("moderationStatus", "==", "in_review"), limit(100))),
        getDocs(query(collection(db, "reports"), where("status", "==", "pending"), limit(100))),
      ]);
      const listings = await Promise.all(
        held.docs.map(async (d) => {
          const checks = await getDoc(doc(db, "listingChecks", d.id));
          return { id: d.id, ...(d.data() as Omit<ReviewListing, "id">), checksDoc: checks.exists() ? (checks.data() as ChecksDoc) : null };
        }),
      );
      listings.sort((a, b) => (a.updatedAt || a.createdAt || "").localeCompare(b.updatedAt || b.createdAt || ""));
      setItems(listings);
      setReports(open.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ListingReport, "id">) })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the queue");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decideListing = async (id: string, action: "approve" | "reject") => {
    setBusy(id);
    try {
      const result = await adminPost<{ refreshed: boolean }>("/api/listings/decide", { propertyId: id, action, reason: reasons[id] });
      setItems((all) => all.filter((i) => i.id !== id));
      if (!result.refreshed) alert("Saved. The public site will show the change within 15 minutes (set MAIN_SITE_URL and LISTING_REFRESH_SECRET to make it instant).");
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const decideReport = async (report: ListingReport, action: "dismiss" | "uphold", listing: "keep" | "in_review" | "rejected", revokeBadge = false) => {
    setBusy(report.id);
    try {
      await adminPost("/api/reports/decide", { reportId: report.id, action, listing, reason: reasons[report.id], revokeBadge });
      setReports((all) => all.filter((r) => r.id !== report.id));
      if (listing === "in_review") void load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-10">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-headline font-black tracking-tighter text-white">Review queue</h1>
          <p className="mt-2 text-sm text-white/50">
            Listings the automated checks held, and reports from students. Aim to decide each within 24 hours.
          </p>
        </div>
        <button onClick={() => void load()} className="flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/5">
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /> Refresh
        </button>
      </header>

      {error && <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}

      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-bold text-white">
          <ShieldAlert className="h-5 w-5 text-amber-300" /> Listings in review ({items.length})
        </h2>
        {!loading && items.length === 0 && <p className="text-sm text-white/40">Nothing waiting.</p>}
        {items.map((item) => (
          <article key={item.id} className="rounded-3xl border border-white/10 bg-white/[0.02] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-xl font-bold text-white">{item.title}</h3>
                <p className="mt-1 text-sm text-white/50">
                  {formatPrice(item)} · {[item.location?.address, item.location?.city, item.location?.state].filter(Boolean).join(", ")}
                  {item.location?.school ? ` · near ${item.location.school}` : ""}
                </p>
                <p className="mt-1 text-xs text-white/40">
                  Landlord {item.landlordId} · trust tier {item.checksDoc?.tier ?? "?"} · {item.updatedAt || item.createdAt}
                </p>
              </div>
              <a href={`${MAIN_SITE}/properties/${item.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm text-primary hover:underline">
                Open listing <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="mt-4 flex gap-3 overflow-x-auto pb-2">
              {(item.images ?? []).map((src) => (
                <a key={src} href={src} target="_blank" rel="noreferrer" className="shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="h-32 w-48 rounded-xl object-cover" />
                </a>
              ))}
              {/* Videos: the automatic check only saw a few frames, so watch them when the Videos check is flagged. */}
              {(item.videos ?? []).map((src, i) => (
                <video key={src} src={src} controls preload="metadata" aria-label={`Video ${i + 1}`} className="h-32 w-48 shrink-0 rounded-xl bg-black object-cover" />
              ))}
            </div>

            <ul className="mt-4 grid gap-2 md:grid-cols-2">
              {(item.checksDoc?.checks ?? []).map((c) => (
                <li key={c.id} className={cn("rounded-xl border p-3 text-sm", outcomeStyle[c.outcome] ?? outcomeStyle.not_run)}>
                  <span className="font-semibold">
                    {c.label}: {c.outcome.replace("_", " ")}
                  </span>
                  <span className="block text-xs opacity-80">{c.reason}</span>
                  {c.detail && Object.keys(c.detail).length > 0 && (
                    <code className="mt-1 block whitespace-pre-wrap break-all text-[11px] opacity-60">{JSON.stringify(c.detail)}</code>
                  )}
                </li>
              ))}
              {!item.checksDoc && <li className="text-sm text-white/40">No check record (held by a report or an admin).</li>}
            </ul>

            <details className="mt-4 text-sm text-white/60">
              <summary className="cursor-pointer text-white/70">Description</summary>
              <p className="mt-2 whitespace-pre-wrap">{item.description}</p>
            </details>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <input
                value={reasons[item.id] ?? ""}
                onChange={(e) => setReasons((r) => ({ ...r, [item.id]: e.target.value }))}
                placeholder="Reason the landlord will see (needed to reject)"
                className="min-w-[280px] flex-1 rounded-xl border border-white/10 bg-black px-4 py-2 text-sm text-white placeholder:text-white/30"
              />
              <button disabled={busy === item.id} onClick={() => void decideListing(item.id, "approve")} className="flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50">
                {busy === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />} Approve
              </button>
              <button disabled={busy === item.id} onClick={() => void decideListing(item.id, "reject")} className="flex items-center gap-2 rounded-xl bg-red-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50">
                <XCircle className="h-4 w-4" /> Reject
              </button>
            </div>
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-bold text-white">
          <Flag className="h-5 w-5 text-red-300" /> Listing reports ({reports.length})
        </h2>
        {!loading && reports.length === 0 && <p className="text-sm text-white/40">No open reports.</p>}
        {reports.map((report) => (
          <article key={report.id} className="rounded-3xl border border-white/10 bg-white/[0.02] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-white">{REPORT_REASON_LABELS[report.reason] ?? report.reason}</h3>
                <p className="mt-1 text-sm text-white/60">
                  “{report.propertyTitle}” · from {report.source === "chat" ? "a chat" : "the listing page"} · {report.createdAt}
                </p>
                {report.note && <p className="mt-2 whitespace-pre-wrap text-sm text-white/80">{report.note}</p>}
                <p className="mt-1 text-xs text-white/40">
                  Reporter {report.reporterId} · landlord {report.landlordId}
                </p>
              </div>
              <a href={`${MAIN_SITE}/properties/${report.propertyId}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm text-primary hover:underline">
                Open listing <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <input
                value={reasons[report.id] ?? ""}
                onChange={(e) => setReasons((r) => ({ ...r, [report.id]: e.target.value }))}
                placeholder="Reason the landlord will see (needed to take down)"
                className="min-w-[260px] flex-1 rounded-xl border border-white/10 bg-black px-4 py-2 text-sm text-white placeholder:text-white/30"
              />
              <button disabled={busy === report.id} onClick={() => void decideReport(report, "dismiss", "keep")} className="rounded-xl border border-white/10 px-3 py-2 text-sm text-white/70 hover:bg-white/5 disabled:opacity-50">
                Dismiss
              </button>
              <button disabled={busy === report.id} onClick={() => void decideReport(report, "uphold", "in_review")} className="rounded-xl bg-amber-400 px-3 py-2 text-sm font-bold text-black disabled:opacity-50">
                Uphold: hold for review
              </button>
              <button disabled={busy === report.id} onClick={() => void decideReport(report, "uphold", "rejected")} className="rounded-xl bg-red-500 px-3 py-2 text-sm font-bold text-black disabled:opacity-50">
                Uphold: take down
              </button>
              <button
                disabled={busy === report.id}
                onClick={() => window.confirm("Take the listing down AND remove this landlord's Verified badge?") && void decideReport(report, "uphold", "rejected", true)}
                className="rounded-xl border border-red-500/40 px-3 py-2 text-sm text-red-300 hover:bg-red-500/10 disabled:opacity-50"
              >
                Take down + remove badge
              </button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
