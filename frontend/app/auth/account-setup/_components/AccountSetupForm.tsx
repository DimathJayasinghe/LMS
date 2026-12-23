"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Institute, StudentBarcode } from "@/lib/types";
import { InstituteBarcodesSection } from "./InstituteBarcodesSection";
import { MobileSection } from "./MobileSection";

interface AccountSetupFormProps {
  institutes: Institute[];
  initialBarcodes: StudentBarcode[];
  initialSetupCompleted: boolean;
  initialPhone: string;
}

export function AccountSetupForm({ institutes, initialBarcodes, initialSetupCompleted, initialPhone }: AccountSetupFormProps) {
  const router = useRouter();
  const [setupCompleted, setSetupCompleted] = useState(initialSetupCompleted);

  return (
    <div className="space-y-8">
      {setupCompleted ? (
        <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          Your profile is complete — you&apos;re all set.
        </div>
      ) : (
        <p className="rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
          We need a mobile number for you or your guardian. If you are under 18, the front desk records your guardian
          and their consent when you visit.
        </p>
      )}

      <MobileSection initialPhone={initialPhone} onCompleteChange={setSetupCompleted} />
      <InstituteBarcodesSection institutes={institutes} initialBarcodes={initialBarcodes} />

      {setupCompleted && (
        <Button onClick={() => router.push("/dashboard")} size="lg" className="w-full sm:w-auto">
          Continue to dashboard
          <ArrowRight aria-hidden />
        </Button>
      )}
    </div>
  );
}
