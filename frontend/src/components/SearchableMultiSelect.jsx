import { useMemo, useState } from "react";
import { Search } from "lucide-react";

const getId = (value) => String(value?._id || value?.id || value || "");

export default function SearchableMultiSelect({
  options,
  values,
  onChange,
  placeholder = "Search employees...",
}) {
  const [query, setQuery] = useState("");
  const selected = new Set(values.map(String));
  const filtered = useMemo(
    () =>
      options.filter((option) =>
        `${option.title || ""} ${option.subtitle || ""}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [options, query],
  );

  const toggle = (id) =>
    onChange(
      selected.has(String(id))
        ? values.filter((value) => String(value) !== String(id))
        : [...values, String(id)],
    );

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white">
      <div className="relative border-b border-slate-200">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={placeholder}
          className="w-full border-0 bg-transparent py-2.5 pl-9 pr-3 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500"
        />
      </div>
      <div className="max-h-36 overflow-y-auto p-1.5">
        {filtered.length ? (
          filtered.map((option) => {
            const id = getId(option.id);
            return (
              <label
                key={id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-700 hover:bg-blue-50"
              >
                <input
                  type="checkbox"
                  checked={selected.has(id)}
                  onChange={() => toggle(id)}
                  className="rounded border-slate-300 text-[#2563EB] focus:ring-blue-500"
                />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {option.title}
                  </span>
                  {option.subtitle && (
                    <span className="block truncate text-[10px] text-slate-500">
                      {option.subtitle}
                    </span>
                  )}
                </span>
              </label>
            );
          })
        ) : (
          <p className="px-2.5 py-3 text-center text-xs text-slate-500">
            No eligible employees found.
          </p>
        )}
      </div>
      <div className="border-t border-slate-100 px-3 py-2 text-[10px] font-medium text-slate-500">
        {values.length} employee{values.length === 1 ? "" : "s"} selected
      </div>
    </div>
  );
}
