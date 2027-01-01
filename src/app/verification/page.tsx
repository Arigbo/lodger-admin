"use client";

import React, { useCallback, useEffect, useState } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { BadgeCheck, ExternalLink, Eye, Loader2, RefreshCw, XCircle } from "lucide-react";
import { db } from "@/lib/firebase";
import { adminPost } from "@/lib/admin-api";
import { cn } from "@/lib/utils";
import { DOCUMENT_TYPE_LABELS, type VerificationRequest } from "@/lib/listing-review";

type Files = { document: { url: string; format: string } | null; propertyPhoto: { url: string; format: string } | null; expiresAt: number };

const isImage = (format?: string) => !!format && format !== "pdf";

/**
 * Landlord verification queue: one ownership/authority document plus a photo
 * taken at the property. Files are private in Cloudinary; links here are
 * signed and expire after 10 minutes. The files are deleted on decision.
 */
export default function VerificationQueuePage() {
  const [requests, setRequests] = useState<VerificationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, Files>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(query(collection(db, "verificationRequests"), where("status", "==", "pending"), limit(100)));
      setRequests(snap.docs.map((d) => ({ ...(d.data() as VerificationRequest), id: d.id })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load requests");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openFiles = async (id: string) => {
    setBusy(id);
    try {
      const result = await adminPost<Omit<Files, "expiresAt"> & { expiresInSeconds: number }>("/api/verification/files", { requestId: id });
      setFiles((f) => ({ ...f, [id]: { document: result.document, propertyPhoto: result.propertyPhoto, expiresAt: Date.now() + result.expiresInSeconds * 1000 } }));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  const decide = async (id: string, action: "approve" | "reject") => {
    if (action === "approve" && !window.confirm("Approve? The landlord gets the Verified landlord badge and the files are deleted.")) return;
    setBusy(id);
    try {
      const result = await adminPost<{ filesDeleted: boolean }>("/api/verification/decide", { requestId: id, action, reason: reasons[id] });
      setRequests((all) => all.filter((r) => r.id !== id));
      if (!result.filesDeleted) alert("Decision saved, but the files could not all be deleted from Cloudinary. Delete them from the lodger/verification folder by hand.");
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-headline font-black tracking-tighter text-white">Landlord verification</h1>
          <p className="mt-2 max-w-2xl text-sm text-white/50">
            Check that the document shows the landlord owns the home or may rent it out, that the name matches their account (or the letter names them as
            caretaker), and that the photo was taken at the property and matches their listings. Approving gives them the Verified landlord badge.
          </p>
        </div>
        <button onClick={() => void load()} className="flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/5">
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /> Refresh
        </button>
      </header>

      {error && <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}
      {!loading && requests.length === 0 && <p className="text-sm text-white/40">No requests waiting.</p>}

      {requests.map((r) => {
        const f = files[r.id];
        const expired = f && f.expiresAt < Date.now();
        return (
          <article key={r.id} className="rounded-3xl border border-white/10 bg-white/[0.02] p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-white">{r.userName || r.userId}</h2>
                <p className="mt-1 text-sm text-white/60">{DOCUMENT_TYPE_LABELS[r.documentType] ?? r.documentType}</p>
                <p className="mt-1 text-xs text-white/40">
                  User {r.userId} · sent {r.createdAt}
                </p>
                {r.note && <p className="mt-2 whitespace-pre-wrap text-sm text-white/80">“{r.note}”</p>}
              </div>
              <button disabled={busy === r.id} onClick={() => void openFiles(r.id)} className="flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-sm text-white/80 hover:bg-white/5 disabled:opacity-50">
                {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} {f && !expired ? "Refresh links" : "View files (10 min links)"}
              </button>
            </div>

            {f && !expired && (
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {(["document", "propertyPhoto"] as const).map((key) => {
                  const file = f[key];
                  return (
                    <div key={key} className="rounded-2xl border border-white/10 p-3">
                      <p className="mb-2 text-xs font-bold uppercase tracking-widest text-white/40">{key === "document" ? "Document" : "Photo at the property"}</p>
                      {!file ? (
                        <p className="text-sm text-white/40">Missing</p>
                      ) : isImage(file.format) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={file.url} alt="" className="max-h-96 w-full rounded-xl object-contain" referrerPolicy="no-referrer" />
                      ) : (
                        <a href={file.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm text-primary hover:underline">
                          Open {file.format.toUpperCase()} <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <input
                value={reasons[r.id] ?? ""}
                onChange={(e) => setReasons((x) => ({ ...x, [r.id]: e.target.value }))}
                placeholder="What they should send instead (needed to reject)"
                className="min-w-[280px] flex-1 rounded-xl border border-white/10 bg-black px-4 py-2 text-sm text-white placeholder:text-white/30"
              />
              <button disabled={busy === r.id} onClick={() => void decide(r.id, "approve")} className="flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50">
                <BadgeCheck className="h-4 w-4" /> Approve
              </button>
              <button disabled={busy === r.id} onClick={() => void decide(r.id, "reject")} className="flex items-center gap-2 rounded-xl bg-red-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50">
                <XCircle className="h-4 w-4" /> Reject
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
