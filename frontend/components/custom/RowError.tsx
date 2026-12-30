/**
 * Why a row's action was refused. It takes a row of its own, pinned to the left edge: the button that raised it sits at
 * the far right of a table that scrolls sideways on a phone, where a message inside the first cell is off screen.
 */
export function RowError({ columns, message }: { columns: number; message: string }) {
  return (
    <tr className="bg-card">
      <td colSpan={columns} className="px-4 pb-3">
        <p role="alert" className="sticky left-4 w-[calc(100vw-4.5rem)] max-w-full wrap-break-word text-xs text-destructive">
          {message}
        </p>
      </td>
    </tr>
  );
}
