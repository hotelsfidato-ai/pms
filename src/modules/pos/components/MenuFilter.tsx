import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { Input, Segmented } from "@/components/ui";
import { useRole } from "@/lib/session";
import { isBarSection, type MenuCategory } from "@/modules/pos/data/till";

/* THE MENU'S SEARCH AND SECTION CHIPS (UXO-14): the order pad's own block
   (D27-267), shared with the Till and the Terminal rather than copied a
   third time. A search looks across the whole menu, whichever tab is open;
   a chip shows one section (tapped again, all of them); Restaurant and Bar
   only when the menu has both, and never to a Bar person (D27-324), whom
   the server gives only the bar's dishes. */
export function useMenuFilter(categories: MenuCategory[], opts: { large?: boolean } = {}) {
  const [search, setSearch] = useState("");
  const [side, setSide] = useState<"restaurant" | "bar">("restaurant");
  const [section, setSection] = useState<string | null>(null);

  const barOnly = useRole() === "bar";
  const split = !barOnly && categories.some(isBarSection) && categories.some((c) => !isBarSection(c));
  const onSide = useMemo(() => split
    ? categories.filter((c) => isBarSection(c) === (side === "bar")) : categories,
  [categories, split, side]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return section ? onSide.filter((c) => c.id === section) : onSide;
    return categories
      .map((c) => ({
        ...c,
        items: c.items.filter((i) =>
          i.name.toLowerCase().includes(q)
          || (i.shortCode ?? "").toLowerCase().includes(q)),
      }))
      .filter((c) => c.items.length > 0);
  }, [categories, onSide, search, section]);

  const controls = (
    <>
      <div className="relative mb-3">
        <Search className={cn("size-4 text-grey-400 absolute top-1/2 -translate-y-1/2 pointer-events-none",
          opts.large ? "left-4" : "left-3")} />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search the menu"
          aria-label="Search the menu"
          className={opts.large ? "h-14 pl-11 pr-4 pointer-coarse:h-14" : "pl-9"}
        />
      </div>

      {!search.trim() && (split || onSide.length > 1) && (
        <div className="mb-4 space-y-3">
          {split && (
            <Segmented
              value={side}
              onChange={(v) => { setSide(v); setSection(null); }}
              options={[{ value: "restaurant", label: "Restaurant" }, { value: "bar", label: "Bar" }]}
            />
          )}
          {onSide.length > 1 && (
            <div className="flex gap-2 flex-wrap">
              {[{ id: null, name: "All" }, ...onSide].map((c) => (
                <button
                  key={c.id ?? "all"}
                  type="button"
                  aria-pressed={section === c.id}
                  onClick={() => setSection(section === c.id ? null : c.id)}
                  className={cn(
                    "press min-h-11 px-3.5 rounded-full border text-base font-medium cursor-pointer",
                    section === c.id
                      ? "border-brand-orange bg-brand-orange-50 text-brand-orange-700"
                      : "border-grey-300 bg-white text-grey-700 hover:border-grey-400 hover:bg-grey-50",
                  )}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {categories.length > 0 && filtered.length === 0 && search.trim() && (
        <p className="text-sm text-grey-600">
          Nothing on the menu matches “{search.trim()}”.
        </p>
      )}
    </>
  );

  return { search, filtered, controls };
}
