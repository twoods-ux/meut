"use client";

import { useState } from "react";

export function FacilityCheckboxList({
  hospitals,
  selectedIds = [],
  name = "hospitalIds",
}: {
  hospitals: { id: string; name: string; hospId: string }[];
  selectedIds?: string[];
  name?: string;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(selectedIds));
  const allSelected =
    hospitals.length > 0 && hospitals.every((hospital) => selected.has(hospital.id));

  function toggleAll() {
    setSelected(
      allSelected ? new Set() : new Set(hospitals.map((hospital) => hospital.id))
    );
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <label className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-800">
        <input
          type="checkbox"
          checked={allSelected}
          onChange={toggleAll}
          disabled={hospitals.length === 0}
        />
        Select all
      </label>
      <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
        {hospitals.map((hospital) => (
          <label
            key={hospital.id}
            className="flex items-start gap-2 text-sm text-slate-700"
          >
            <input
              type="checkbox"
              name={name}
              value={hospital.id}
              checked={selected.has(hospital.id)}
              onChange={() => toggle(hospital.id)}
              className="mt-0.5"
            />
            <span>
              {hospital.name}{" "}
              <span className="text-slate-400">({hospital.hospId})</span>
            </span>
          </label>
        ))}
      </div>
      {selected.size === 0 ? (
        <p className="mt-2 text-xs text-amber-700">Select at least one facility.</p>
      ) : (
        <p className="mt-2 text-xs text-slate-500">{selected.size} selected</p>
      )}
    </div>
  );
}
