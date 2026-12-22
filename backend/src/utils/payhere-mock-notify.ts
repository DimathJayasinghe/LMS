/** Posts a notify body to a notify URL the way PayHere does (form-encoded, server to server). Shared by the mock page and the dev script. */
export const postNotify = async (body: URLSearchParams, url: string): Promise<{ ok: boolean; status: number; detail?: string }> => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (res.ok) return { ok: true, status: res.status };
  const text = await res.text().catch(() => '');
  let detail = text.slice(0, 200);
  try {
    const message = (JSON.parse(text) as { message?: unknown }).message;
    if (typeof message === 'string') detail = message;
  } catch {
    // not JSON; keep the raw start of the body
  }
  return { ok: false, status: res.status, detail };
};
