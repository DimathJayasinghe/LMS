"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import type { ApiSuccess, User } from "@/lib/types";

const field =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

interface MobileSectionProps {
  initialPhone: string;
  /** Called with the server's recomputed profile-complete flag after each save. */
  onCompleteChange: (complete: boolean) => void;
}

export function MobileSection({ initialPhone, onCompleteChange }: MobileSectionProps) {
  const [phone, setPhone] = useState(initialPhone);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await api.patch<ApiSuccess<User>>("/users/me/profile", { phone: phone.trim() || null });
      onCompleteChange(Boolean(res.data.setupCompleted));
      setSaved(true);
    } catch (e) {
      // A 400 carries the reason per field ("... must be a Sri Lankan mobile ..."); the top-level message is only "Validation failed".
      setError(e instanceof ApiError ? (e.fields?.[0]?.message ?? e.message) : "Could not save your mobile number.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Your mobile number</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A Sri Lankan mobile such as 077 123 4567. We use it for class and payment messages.
        </p>
      </div>

      {initialPhone ? (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-foreground">Mobile number</p>
          <p className="text-sm" data-testid="mobile-on-file">{initialPhone}</p>
          <p className="text-xs text-muted-foreground">To change your mobile number, ask the front desk.</p>
        </div>
      ) : (
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1 space-y-1.5">
          <label htmlFor="mobile" className="text-sm font-medium text-foreground">
            Mobile number
          </label>
          <input
            id="mobile"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="077 123 4567"
            className={field}
          />
        </div>
        <Button onClick={() => void save()} disabled={saving} variant="outline">
          {saving && <Loader2 className="animate-spin" aria-hidden />}
          Save
        </Button>
      </div>
      )}

      {saved && !error && (
        <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400" role="status">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          Saved.
        </p>
      )}
      {error && (
        <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
          <AlertCircle className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </section>
  );
}
