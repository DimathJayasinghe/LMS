"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";

export interface PrintableCard {
  id: string;
  name: string;
  indexNumber: number;
  barcode: string;
}

/**
 * Many cards for the printer, one per page (A6-sized content), shown only by the print stylesheet (`body[data-print-slip]`).
 * The index number is printed beside the QR so a clerk can still find a student by hand.
 */
export function CardSheet({ cards }: { cards: PrintableCard[] }) {
  useEffect(() => {
    document.body.dataset.printSlip = "true";
    return () => { delete document.body.dataset.printSlip; };
  }, []);

  return createPortal(
    <div className="print-slip-root font-sans text-black">
      {cards.map((card) => (
        <section key={card.id} className="flex items-center justify-between gap-6 p-8" style={{ breakAfter: "page", minHeight: "10cm" }}>
          <dl className="space-y-2 text-lg">
            <div><dt className="text-sm text-gray-600">Student</dt><dd className="font-semibold">{card.name}</dd></div>
            <div><dt className="text-sm text-gray-600">Index number</dt><dd className="font-semibold">#{card.indexNumber}</dd></div>
          </dl>
          <div className="text-center">
            <QRCodeSVG value={card.barcode} size={140} />
            <p className="mt-2 font-mono text-sm">{card.barcode}</p>
          </div>
        </section>
      ))}
    </div>,
    document.body,
  );
}
