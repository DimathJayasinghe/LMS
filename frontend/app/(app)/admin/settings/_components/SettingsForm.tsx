"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { settingChoices, settingLabel } from "@/lib/setting-labels";

export interface Setting { key: string; value: unknown; default: unknown }

function SettingField({ setting, hidden }: { setting: Setting; hidden: boolean }) {
  const initial = Array.isArray(setting.value) ? setting.value.join(", ") : setting.value;
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const label = settingLabel(setting.key);
  const fixed = setting.key === "exams.marking.markerMayOverrideTeacher";
  const save = async (): Promise<void> => {
    setBusy(true); setMessage("");
    try {
      const nextValue = Array.isArray(setting.default) && typeof value === "string"
        ? value.split(",").map((part) => part.trim()).filter(Boolean) : value;
      await api.patch(`/settings/${encodeURIComponent(setting.key)}`, { value: nextValue });
      setSaved(value);
      setMessage("Saved.");
    } catch (error) { setMessage(error instanceof ApiError ? error.message : "Could not save. Try again."); }
    finally { setBusy(false); }
  };
  const controlClass = "w-full min-w-0 rounded-md border border-border bg-background px-3 py-2";
  return <div hidden={hidden} className={hidden ? "" : "grid gap-2 border-t border-border py-4 sm:grid-cols-[1fr_12rem_auto] sm:items-center"}>
    <label htmlFor={setting.key} className="text-sm font-medium break-words">{label}</label>
    {typeof setting.default === "boolean" ? <select id={setting.key} className={controlClass} value={String(value)} disabled={fixed || busy} onChange={(event) => setValue(event.target.value === "true")}><option value="true">On</option><option value="false">Off</option></select>
      : typeof setting.default === "number" ? <input id={setting.key} className={controlClass} type="number" value={typeof value === "number" ? value : ""} disabled={busy} onChange={(event) => setValue(event.target.value === "" ? null : Number(event.target.value))} />
      : Array.isArray(setting.default) ? <input id={setting.key} className={controlClass} value={typeof value === "string" ? value : ""} disabled={busy} onChange={(event) => setValue(event.target.value)} />
      : <select id={setting.key} className={controlClass} value={String(value)} disabled={busy} onChange={(event) => setValue(event.target.value)}>{settingChoices(setting.key).map(([option, text]) => <option key={option} value={option}>{text}</option>)}</select>}
    <button type="button" className="rounded-md border border-border px-3 py-2 text-sm disabled:opacity-50" disabled={busy || fixed || value === saved} aria-label={`Save ${label}`} onClick={() => void save()}>Save</button>
    {fixed && <p className="text-xs text-muted-foreground">Fixed policy</p>}
    {message && <p role="status" className="text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 sm:col-span-3">{message}</p>}
  </div>;
}

/** Every typed word must appear somewhere in the setting's group, name or key. */
const matches = (setting: Setting, query: string): boolean => {
  const text = `${setting.key} ${settingLabel(setting.key)}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
};

export function SettingsForm({ settings }: { settings: Setting[] }) {
  const [query, setQuery] = useState("");
  if (!settings.length) return <p>No settings available.</p>;
  const groups = [...new Set(settings.map((setting) => setting.key.split(".")[0]))];
  const shown = new Set(settings.filter((setting) => matches(setting, query.trim())).map((setting) => setting.key));
  return <div className="space-y-6">
    {/* Only the search stays pinned; the group links wrap onto as many rows as they need, so nothing scrolls sideways. */}
    <div className="sticky top-16 z-10 bg-background py-2">
      <input type="search" aria-label="Search settings" placeholder="Search settings, for example grace or late" value={query} onChange={(event) => setQuery(event.target.value)} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none" />
    </div>
    {!query && <nav aria-label="Setting groups" className="flex flex-wrap gap-2">{groups.map((group) => <a key={group} href={`#settings-${group}`} className="inline-flex h-9 pointer-coarse:h-11 items-center rounded-full border border-border px-4 text-sm capitalize hover:bg-muted active:bg-muted">{group}</a>)}</nav>}
    {shown.size === 0 && <p role="status" className="text-sm text-muted-foreground">No setting matches “{query.trim()}”.</p>}
    {groups.map((group) => {
      const inGroup = settings.filter((setting) => setting.key.startsWith(`${group}.`));
      const empty = !inGroup.some((setting) => shown.has(setting.key));
      // Hidden, not removed, so a value typed but not yet saved survives a search.
      return <section key={group} id={`settings-${group}`} hidden={empty} className="min-w-0 scroll-mt-32 rounded-xl border border-border p-4 transition-colors target:border-foreground"><h2 className="pb-2 text-lg font-semibold capitalize">{group}</h2>{inGroup.map((setting) => <SettingField key={setting.key} setting={setting} hidden={!shown.has(setting.key)} />)}</section>;
    })}
  </div>;
}
