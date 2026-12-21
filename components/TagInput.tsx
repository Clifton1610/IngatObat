"use client";
import { useState } from "react";
import { Button, inputClass } from "./ui";
import { IconX } from "./icons";

/** Editable list of short text items (allergies, intolerances). */
export function TagInput({
  id,
  values,
  onChange,
  placeholder,
  suggestions = [],
}: {
  id: string;
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = (v: string) => {
    const t = v.trim();
    if (t && !values.some((x) => x.toLowerCase() === t.toLowerCase())) onChange([...values, t]);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      {values.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-3 pr-1 font-medium text-brand-900">
              {v}
              <button type="button" onClick={() => onChange(values.filter((x) => x !== v))}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-brand-100" aria-label={`Hapus ${v}`}>
                <IconX className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input id={id} className={inputClass} value={draft} placeholder={placeholder} maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            }
          }} />
        <Button type="button" variant="secondary" onClick={() => add(draft)} disabled={!draft.trim()}>Tambah</Button>
      </div>
      {suggestions.filter((s) => !values.includes(s)).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.filter((s) => !values.includes(s)).map((s) => (
            <button key={s} type="button" onClick={() => add(s)}
              className="min-h-9 rounded-full border border-dashed border-slate-300 px-3 text-sm text-slate-600 hover:border-brand-500">
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
