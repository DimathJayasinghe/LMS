import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";
import { SectionHeading } from "./SectionHeading";

/** The two student screens of a class, as large targets instead of two long lists on the class page. */
export function StudentLinks({ classId, count }: { classId: string; count: number }) {
  const links = [
    { href: `/classes/${classId}/students`, title: "Student list", text: "Who is enrolled and their recent attendance." },
    { href: `/classes/${classId}/attendance`, title: "Attendance", text: "Mark or correct attendance for a session." },
  ];
  return (
    <section>
      <SectionHeading icon={Users} title={`Students (${count})`} />
      <div className="grid gap-3 sm:grid-cols-2">
        {links.map((link) => (
          <Link key={link.href} href={link.href} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-foreground">{link.title}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{link.text}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ))}
      </div>
    </section>
  );
}
