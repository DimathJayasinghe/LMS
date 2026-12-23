"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";

export interface ReissuedCard {
  user: { id: string; name: string; indexNumber: number };
  barcode: string;
}

/**
 * The replacement card: name, index number and the QR of the new code. Like the registration slip it lives in a portal on the
 * page body so the print stylesheet can show only this (`body[data-print-slip]`). The index number is printed beside the QR so a
 * clerk can still find the student by hand.
 */
export function ReplacementCardSlip({ card }: { card: ReissuedCard }) {
  useEffect(() => {
    document.body.dataset.printSlip = "true";
    return () => { delete document.body.dataset.printSlip; };
  }, []);

  return createPortal(
    <div className="print-slip-root p-8 font-sans text-black">
      <h1 className="text-2xl font-bold">Replacement card</h1>
      <div className="mt-6 flex items-start justify-between gap-8">
        <dl className="space-y-3 text-lg">
          <div><dt className="text-sm text-gray-600">Student</dt><dd className="font-semibold">{card.user.name}</dd></div>
          <div><dt className="text-sm text-gray-600">Index number</dt><dd className="font-semibold">#{card.user.indexNumber}</dd></div>
        </dl>
        <div className="text-center">
          <QRCodeSVG value={card.barcode} size={140} />
          <p className="mt-2 font-mono text-sm">{card.barcode}</p>
        </div>
      </div>
      <p className="mt-8 text-sm">Show this card at the door to mark your attendance. Any earlier card or phone code no longer works.</p>
    </div>,
    document.body,
  );
}
