"use client";

import { useState } from "react";
import { AlertCircle, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { ApiSuccess, Institute, StudentBarcode } from "@/lib/types";

const field =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

interface InstituteBarcodesSectionProps {
  institutes: Institute[];
  initialBarcodes: StudentBarcode[];
}

export function InstituteBarcodesSection({ institutes, initialBarcodes }: InstituteBarcodesSectionProps) {
  const [barcodes, setBarcodes] = useState(initialBarcodes);
  const availableInstitutes = institutes.filter((i) => !barcodes.some((b) => b.instituteId === i.id));
  const [instituteId, setInstituteId] = useState(availableInstitutes[0]?.id ?? "");
  const [barcodeValue, setBarcodeValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addBarcode = async (): Promise<void> => {
    if (!instituteId) {
      setError("Choose an institute.");
      return;
    }
    if (!barcodeValue.trim()) {
      setError("Enter the barcode printed on your institute card.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post<ApiSuccess<StudentBarcode>>("/users/me/institute-barcodes", {
        instituteId,
        barcode: barcodeValue.trim(),
      });
      setBarcodes((prev) => [...prev, res.data]);
      setBarcodeValue("");
      const next = availableInstitutes.find((i) => i.id !== instituteId);
      setInstituteId(next?.id ?? "");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not register this barcode.");
    } finally {
      setSubmitting(false);
    }
  };

  const removeBarcode = async (id: string): Promise<void> => {
    try {
      await api.del(`/users/me/institute-barcodes/${id}`);
      setBarcodes((prev) => prev.filter((b) => b.id !== id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not remove this barcode.");
    }
  };

  return (
    <section className="space-y-4 border-t border-border pt-6">
      <div>
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Institute barcodes</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Optional — only if you attend physical classes at one of our institutes. Enter the barcode printed on the card
          each institute already gave you.
        </p>
      </div>

      {barcodes.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
          {barcodes.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 bg-card px-4 py-3">
              <div>
                <p className="text-sm font-medium text-foreground">{b.institute.name}</p>
                <p className="font-mono text-xs text-muted-foreground">{b.barcode}</p>
              </div>
              <button
                type="button"
                onClick={() => void removeBarcode(b.id)}
                aria-label={`Remove barcode for ${b.institute.name}`}
                className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {availableInstitutes.length > 0 ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-40 flex-1 space-y-1.5">
            <label htmlFor="institute" className="text-sm font-medium text-foreground">
              Institute
            </label>
            <select id="institute" value={instituteId} onChange={(e) => setInstituteId(e.target.value)} className={field}>
              {availableInstitutes.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.code})
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-40 flex-1 space-y-1.5">
            <label htmlFor="barcode" className="text-sm font-medium text-foreground">
              Barcode
            </label>
            <input
              id="barcode"
              value={barcodeValue}
              onChange={(e) => setBarcodeValue(e.target.value)}
              placeholder="e.g. NUG-4821"
              className={field}
            />
          </div>
          <Button onClick={() => void addBarcode()} disabled={submitting} variant="outline">
            {submitting && <Loader2 className="animate-spin" aria-hidden />}
            Add
          </Button>
        </div>
      ) : institutes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No institutes are configured yet.</p>
      ) : null}

      {error && (
        <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
          <AlertCircle className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </section>
  );
}
