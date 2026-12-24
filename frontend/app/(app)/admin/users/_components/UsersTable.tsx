import Link from "next/link";
import type { Role, UserListRow } from "@/lib/types";
import { UserRow } from "./UserRow";

interface Props {
  users: UserListRow[];
  viewerId: string;
  viewerRole: Role;
}

const heading = "px-4 py-3 font-medium";

/**
 * One table in the page at every width. Below a 56rem container it is restyled into cards, so nothing scrolls sideways
 * on a phone; the roles are spelled out because changing `display` can drop a table's own semantics.
 */
export function UsersTable({ users, viewerId, viewerRole }: Props) {
  if (users.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-10 text-center text-sm text-muted-foreground">
        <p>No users match these filters.</p>
        <Link href="/admin/users" className="mt-3 inline-flex items-center rounded-lg border border-border bg-background px-3 py-2 text-foreground pointer-coarse:min-h-11 hover:bg-muted">
          Clear filters
        </Link>
      </div>
    );
  }

  const viewer = { id: viewerId, role: viewerRole };

  return (
    <div className="@container">
      <div className="overflow-hidden rounded-2xl border border-border @4xl:overflow-x-auto">
        <table role="table" className="block w-full text-sm @4xl:table">
          <thead role="rowgroup" className="hidden bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground @4xl:table-header-group">
            <tr role="row">
              <th role="columnheader" className={heading}>User</th>
              <th role="columnheader" className={heading}>Index</th>
              <th role="columnheader" className={heading}>Role</th>
              <th role="columnheader" className={heading}>Entrance code</th>
              <th role="columnheader" className={heading}>Status</th>
              <th role="columnheader" className={heading}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-border @4xl:table-row-group">
            {users.map((user) => <UserRow key={user.id} user={user} viewer={viewer} />)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
