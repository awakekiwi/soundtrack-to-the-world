import { useEffect, useMemo, useRef, useState } from "react";
import { useAutoHide } from "@/lib/useAutoHide";
import { ChevronUp, Flame, Folder, Gem, Globe2, Loader2, Pencil, Plus, Search, SlidersHorizontal, Star, X } from "lucide-react";
import {
  EMPTY_FILTERS,
  FAMILIES,
  FAMILY_BY_ID,
  filtersActive,
  placeLine,
  type FamilyId,
  type Filters,
  type Station,
} from "@/lib/stations";

interface Props {
  filters: Filters;
  setFilters: (f: Filters) => void;
  matched: Station[];
  familyCounts: Record<FamilyId, number>;
  languages: { language: string; count: number }[];
  currentId?: string;
  onPick: (s: Station) => void;
  onDeepSearch: () => void;
  deepSearching: boolean;
  deepNote: string | null;
  favIds: Set<string>;
  onToggleFav: (s: Station) => void;
  onAddStation: () => void;
  /** False when every station is already loaded (nothing deeper to dig) */
  canDig: boolean;
  /** The results below are still catching up with what was just typed */
  searching?: boolean;
  /** Changes when the globe is touched: on phones, fold the panel away */
  collapseKey?: number;
  /** Trending is still being fetched */
  trendLoading?: boolean;
  /** Smart favourites: folders and notes you've given your favourites */
  favMeta?: Map<string, { folder?: string; note?: string }>;
  folders?: string[];
  /** Pro: set a favourite's folder and note (undefined hides the editor) */
  onEditFav?: (id: string, patch: { folder?: string; note?: string }) => void;
}

const isPhone = () => typeof window !== "undefined" && window.innerWidth < 640;

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export default function TunePanel(p: Props) {
  // Folded on phones so the globe gets the screen; open on bigger screens
  const [open, setOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 640);
  // The filters tuck away after a few quiet seconds, like the other panels
  const root = useRef<HTMLDivElement>(null);
  useAutoHide(root, open, () => setOpen(false));
  const f = p.filters;
  const active = filtersActive(f);
  const set = (patch: Partial<Filters>) => p.setFilters({ ...f, ...patch });
  const toggleFamily = (id: FamilyId) =>
    set({ families: f.families.includes(id) ? f.families.filter((x) => x !== id) : [...f.families, id] });

  // On phones the globe matters most: picking a station (or touching the
  // globe) folds the panel away and drops the keyboard; the chosen filters
  // stay pinned under the search box
  const fold = () => {
    if (!isPhone()) return;
    setOpen(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const pick = (s: Station) => {
    p.onPick(s);
    fold();
  };
  useEffect(() => {
    if (p.collapseKey) fold();
  }, [p.collapseKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const filterCount = f.families.length + (f.language ? 1 : 0) + (f.gemsOnly ? 1 : 0) + (f.favsOnly ? 1 : 0) + (f.trending ? 1 : 0);
  // Once a style is picked, the full set of style buttons tucks away (the
  // picked ones sit under the search box); "+ Style" brings them back
  const [addingStyle, setAddingStyle] = useState(false);
  const showStyles = f.families.length === 0 || addingStyle;
  useEffect(() => {
    if (f.families.length === 0) setAddingStyle(false);
  }, [f.families.length]);
  const pickStyle = (id: FamilyId) => {
    toggleFamily(id);
    setAddingStyle(false);
  };

  // Show the busiest matches first; in gems mode the quietest are the point
  const [folder, setFolder] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const list = useMemo(() => {
    let arr = [...p.matched];
    if (f.favsOnly && folder) arr = arr.filter((s) => p.favMeta?.get(s.id)?.folder === folder);
    // Trending arrives already ranked by how fast it's rising
    if (!f.trending) arr.sort((a, b) => (f.gemsOnly ? a.clicks - b.clicks || a.name.localeCompare(b.name) : b.clicks - a.clicks));
    return arr.slice(0, 80);
  }, [p.matched, f.gemsOnly, f.trending, f.favsOnly, folder, p.favMeta]);
  // A folder that's gone (renamed, emptied) stops filtering
  useEffect(() => {
    if (folder && !p.folders?.includes(folder)) setFolder(null);
  }, [p.folders, folder]);

  return (
    <div ref={root} className="pointer-events-auto w-full sm:w-[340px] rounded-2xl bg-popover/70 backdrop-blur-xl ring-1 ring-ink/10 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.7)] flex flex-col max-h-full min-h-0 overflow-hidden">
      {/* Search row (always visible) */}
      <div className="flex items-center gap-2 px-3 py-2.5 shrink-0">
        <Search className="w-4 h-4 text-muted-foreground shrink-0" />
        <input
          value={f.query}
          onChange={(e) => set({ query: e.target.value })}
          onFocus={() => setOpen(true)}
          placeholder="Search stations, places…"
          className="flex-1 min-w-0 bg-transparent outline-none text-sm placeholder:text-muted-foreground/70"
        />
        {active && (
          <button
            onClick={() => p.setFilters(EMPTY_FILTERS)}
            className="tap text-muted-foreground hover:text-foreground"
            aria-label="Clear filters"
            title="Clear"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={() => {
            const on = !f.favsOnly;
            set({ favsOnly: on });
            // Straight to the list: no extra tap to open the panel
            if (on) setOpen(true);
          }}
          className={`tap flex items-center gap-1 shrink-0 px-2 py-1.5 sm:px-1.5 sm:py-1 rounded-full transition active:scale-95 ${
            f.favsOnly ? "bg-amber-300/25 text-amber-200 ring-2 ring-amber-300/90 shadow-[0_0_14px_rgba(252,211,77,0.45)]" : "text-muted-foreground hover:text-amber-200"
          }`}
          aria-label={f.favsOnly ? "Show all stations" : "Show your favourites"}
          aria-pressed={f.favsOnly}
          title="Your favourites"
        >
          <Star className={`w-[18px] h-[18px] sm:w-4 sm:h-4 ${f.favsOnly || p.favIds.size > 0 ? "fill-current" : ""} ${!f.favsOnly && p.favIds.size > 0 ? "text-amber-300/80" : ""}`} />
          {p.favIds.size > 0 && <span className="text-[11px] tabular-nums">{p.favIds.size}</span>}
          {f.favsOnly && <X className="w-3.5 h-3.5 sm:w-3 sm:h-3 -mr-0.5 opacity-80" />}
        </button>
        <button
          onClick={p.onAddStation}
          className="tap px-1 sm:px-0 text-muted-foreground hover:text-foreground"
          aria-label="Add a station"
          title="Add a station by its stream link"
        >
          <Plus className="w-5 h-5 sm:w-4 sm:h-4" />
        </button>
        <button
          onClick={() => setOpen(!open)}
          className={`flex items-center gap-1.5 shrink-0 pl-2.5 pr-3 py-1.5 sm:pl-2 sm:pr-2.5 sm:py-1 rounded-full text-[13px] sm:text-[12px] font-medium ring-1 transition active:scale-95 ${
            open ? "ring-ink/15 text-muted-foreground hover:text-foreground" : "bg-primary/15 ring-primary/40 text-primary hover:bg-primary/25"
          }`}
          aria-label={open ? "Hide filters" : "Show filters"}
          aria-expanded={open}
        >
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <SlidersHorizontal className="w-3.5 h-3.5" />}
          {open ? "Hide" : "Filters"}
          {!open && filterCount > 0 && (
            <span className="min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] leading-4 text-center">{filterCount}</span>
          )}
        </button>
      </div>

      {/* The chosen filters stay pinned under the search box, open or
          folded. Tap × to drop one (the full set of styles comes back) */}
      {(filterCount - (f.favsOnly ? 1 : 0) > 0 || (open && f.families.length > 0)) && (
        <div className="flex items-center gap-1.5 px-3 pb-2.5 -mt-0.5 overflow-x-auto scroll-thin shrink-0 [&>*]:shrink-0">
          {f.families.map((id) => {
            const fam = FAMILY_BY_ID[id];
            return (
              <Pinned key={id} onRemove={() => toggleFamily(id)} label={`Remove ${fam.label}`}>
                <span className="w-2 h-2 rounded-full" style={{ background: fam.color, boxShadow: `0 0 6px ${fam.color}` }} />
                {fam.label}
              </Pinned>
            );
          })}
          {f.language && (
            <Pinned onRemove={() => set({ language: "" })} label="Remove language">
              <Globe2 className="w-3 h-3" />
              {titleCase(f.language)}
            </Pinned>
          )}
          {f.trending && (
            <Pinned onRemove={() => set({ trending: false })} label="Remove trending">
              <Flame className="w-3 h-3 text-orange-400" />
              Trending
            </Pinned>
          )}
          {f.gemsOnly && (
            <Pinned onRemove={() => set({ gemsOnly: false })} label="Remove hidden gems">
              <Gem className="w-3 h-3" />
              Gems
            </Pinned>
          )}
          {open && f.families.length > 0 && !addingStyle && (
            <button
              onClick={() => setAddingStyle(true)}
              className="flex items-center gap-1 px-2.5 py-1 sm:px-2 sm:py-0.5 rounded-full border border-dashed border-ink/25 text-[12px] sm:text-[11px] text-muted-foreground hover:text-foreground"
            >
              <Plus className="w-3 h-3" /> Style
            </button>
          )}
          {!open && (
            <button onClick={() => setOpen(true)} className="text-[11px] text-muted-foreground hover:text-foreground pl-1">
              {p.searching ? "…" : `${p.matched.length.toLocaleString()} stations`}
            </button>
          )}
        </div>
      )}

      {open && (
        <div className="flex flex-col flex-1 min-h-0 border-t border-ink/10 animate-in fade-in slide-in-from-top-1 duration-200">
          {/* Sound families (tucked away once one is picked: see above) */}
          {/* While results are listed, the chips fold into one sideways-
              scrolling row so the list gets the room */}
          {showStyles && (
          <div
            className={`px-3 pt-3 flex gap-1.5 shrink-0 ${
              active ? "flex-nowrap overflow-x-auto scroll-thin pb-1 [&>button]:shrink-0" : "flex-wrap"
            }`}
          >
            {FAMILIES.map((fam) => {
              const on = f.families.includes(fam.id);
              const n = p.familyCounts[fam.id] ?? 0;
              return (
                <button
                  key={fam.id}
                  onClick={() => pickStyle(fam.id)}
                  className={`flex items-center gap-1.5 pl-2 pr-2.5 py-1 rounded-full text-[12px] ring-1 transition ${
                    on ? "bg-ink/15 ring-ink/25 text-foreground" : "ring-ink/10 text-muted-foreground hover:text-foreground hover:ring-ink/20"
                  }`}
                  style={on ? { boxShadow: `inset 0 0 0 1px ${fam.color}66` } : undefined}
                >
                  <span className="w-2 h-2 rounded-full" style={{ background: fam.color, boxShadow: on ? `0 0 8px ${fam.color}` : undefined }} />
                  {fam.label}
                  {n > 0 && <span className="text-[10px] opacity-60">{n.toLocaleString()}</span>}
                </button>
              );
            })}
          </div>
          )}

          {/* Language, favourites, trending, gems (wrapping on narrow phones) */}
          <div className={`px-3 pb-3 flex flex-wrap items-center gap-2 shrink-0 ${showStyles ? "pt-2.5" : "pt-1"}`}>
            <label className="flex items-center gap-1.5 flex-1 min-w-[150px] rounded-full ring-1 ring-ink/10 px-2.5 py-1 text-[12px]">
              <Globe2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <select
                value={f.language}
                onChange={(e) => set({ language: e.target.value })}
                className="flex-1 min-w-0 bg-transparent outline-none cursor-pointer"
                aria-label="Language"
              >
                <option value="" className="bg-popover">Any language</option>
                {p.languages.map((l) => (
                  <option key={l.language} value={l.language} className="bg-popover">
                    {titleCase(l.language)} ({l.count})
                  </option>
                ))}
              </select>
            </label>
            <button
              onClick={() => set({ favsOnly: !f.favsOnly })}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] ring-1 transition ${
                f.favsOnly
                  ? "ring-amber-300/90 text-amber-200 bg-amber-300/20 font-medium shadow-[0_0_10px_rgba(252,211,77,0.35)]"
                  : "ring-ink/10 text-muted-foreground hover:text-amber-200"
              }`}
              title={f.favsOnly ? "Back to all stations" : "Only your favourite stations"}
              aria-pressed={f.favsOnly}
            >
              <Star className={`w-3.5 h-3.5 ${f.favsOnly ? "fill-current" : ""}`} /> Favourites
              {f.favsOnly && <X className="w-3.5 h-3.5 -mr-1 opacity-80" />}
            </button>
            <button
              onClick={() => set({ trending: !f.trending, gemsOnly: false })}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] ring-1 transition ${
                f.trending ? "ring-orange-400/60 text-orange-300 bg-orange-400/10" : "ring-ink/10 text-muted-foreground hover:text-foreground"
              }`}
              title="Trending: stations whose listening is rising fastest right now, around the world"
            >
              <Flame className="w-3.5 h-3.5" /> Trending
            </button>
            <button
              onClick={() => set({ gemsOnly: !f.gemsOnly, trending: false })}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] ring-1 transition ${
                f.gemsOnly ? "ring-accent/60 text-accent bg-accent/10" : "ring-ink/10 text-muted-foreground hover:text-foreground"
              }`}
              title="Hidden gems: stations hardly anyone is listening to right now"
            >
              <Gem className="w-3.5 h-3.5" /> Gems
            </button>
          </div>

          {/* Results */}
          {active && (
            <div className="border-t border-ink/10 flex flex-col flex-1 min-h-0">
              <div className="px-3 py-2 text-[11px] uppercase tracking-wider text-muted-foreground flex justify-between shrink-0">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="shrink-0">{p.searching ? "Searching…" : `${(f.favsOnly && folder ? list.length : p.matched.length).toLocaleString()} on the globe`}</span>
                </span>
                {p.matched.length > list.length && <span>showing {list.length}</span>}
              </div>
              {f.favsOnly && !!p.folders?.length && (
                <div className="flex gap-1 px-3 pb-2 overflow-x-auto scroll-thin shrink-0">
                  {[null, ...p.folders].map((name) => (
                    <button
                      key={name ?? "*"}
                      onClick={() => setFolder(name)}
                      className={`shrink-0 flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] ring-1 transition ${
                        folder === name ? "ring-amber-300/60 text-amber-200 bg-amber-300/10" : "ring-ink/10 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {name && <Folder className="w-3 h-3" />}
                      {name ?? "All"}
                    </button>
                  ))}
                </div>
              )}
              <div className={`overflow-y-auto scroll-thin flex-1 min-h-[96px] pb-2 transition-opacity ${p.searching ? "opacity-50" : ""}`}>
                {list.map((s) => {
                  const fam = FAMILY_BY_ID[s.family];
                  const on = s.id === p.currentId;
                  const fav = p.favIds.has(s.id);
                  const meta = fav ? p.favMeta?.get(s.id) : undefined;
                  if (editing === s.id && fav && p.onEditFav)
                    return (
                      <FavEditor
                        key={s.id}
                        name={s.name}
                        folder={meta?.folder}
                        note={meta?.note}
                        folders={p.folders ?? []}
                        onSave={(patch) => {
                          p.onEditFav?.(s.id, patch);
                          setEditing(null);
                        }}
                        onCancel={() => setEditing(null)}
                      />
                    );
                  return (
                    <div
                      key={s.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => pick(s)}
                      onKeyDown={(e) => e.key === "Enter" && pick(s)}
                      className={`group w-full text-left flex items-start gap-2.5 px-3 py-1.5 hover:bg-ink/5 transition cursor-pointer ${on ? "bg-ink/10" : ""}`}
                    >
                      <span className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: fam.color }} />
                      <span className="min-w-0">
                        <span className="block text-sm truncate">{s.name}</span>
                        <span className="block text-[11px] text-muted-foreground truncate">
                          {placeLine(s)}
                          {s.tags.length > 0 && <span className="italic"> · {s.tags.slice(0, 3).join(", ")}</span>}
                        </span>
                        {meta && (meta.note || (meta.folder && !folder)) && (
                          <span className="block text-[11px] text-amber-200/80 truncate">
                            {meta.folder && !folder && <span className="mr-1">📁 {meta.folder}</span>}
                            {meta.note && <span className="italic">“{meta.note}”</span>}
                          </span>
                        )}
                      </span>
                      {fav && p.onEditFav && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditing(s.id);
                          }}
                          className="tap ml-auto mt-0.5 p-1 rounded-full shrink-0 text-muted-foreground/50 opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 hover:text-foreground transition"
                          aria-label="Folder and note"
                          title="Put in a folder, add a note"
                        >
                          <Pencil className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          p.onToggleFav(s);
                        }}
                        className={`tap ${fav && p.onEditFav ? "" : "ml-auto"} mt-0.5 p-1 rounded-full shrink-0 transition ${
                          fav ? "text-amber-300" : "text-muted-foreground/40 opacity-0 group-hover:opacity-100 [@media(pointer:coarse)]:opacity-100 hover:text-amber-200"
                        }`}
                        aria-label={fav ? "Remove from favourites" : "Add to favourites"}
                      >
                        <Star className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${fav ? "fill-current" : ""}`} />
                      </button>
                    </div>
                  );
                })}
                {p.matched.length === 0 && (
                  <div className="px-3 py-3 text-sm text-muted-foreground">
                    {f.favsOnly && p.favIds.size === 0
                      ? "No favourites yet. Tap the ☆ next to a station's name to save it here."
                      : f.trending && p.trendLoading
                        ? "Finding what's trending around the world…"
                        : "Nothing on the globe matches that yet."}
                  </div>
                )}
              </div>
              {f.query.trim() && p.canDig && (
                <button
                  onClick={p.onDeepSearch}
                  disabled={p.deepSearching}
                  className="shrink-0 mx-3 my-2 flex items-center justify-center gap-2 rounded-xl ring-1 ring-ink/10 hover:ring-ink/25 px-2 py-1.5 text-[12px] text-muted-foreground hover:text-foreground transition disabled:opacity-60"
                >
                  {p.deepSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  <span className="truncate">Dig deeper: search everywhere for “{f.query.trim()}”</span>
                </button>
              )}
              {p.deepNote && <div className="shrink-0 px-3 pb-2.5 -mt-1 text-[11px] text-muted-foreground">{p.deepNote}</div>}
            </div>
          )}

          {/* While results are listed, the + in the search row does this, so
              the list keeps the whole panel */}
          {!active && (
            <button
              onClick={p.onAddStation}
              className="shrink-0 flex items-center gap-1.5 px-3 py-2 border-t border-ink/10 text-[12px] text-muted-foreground hover:text-foreground hover:bg-ink/5 transition"
            >
              <Plus className="w-3.5 h-3.5" /> Add a station by its stream link
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** A small filter chip pinned under the search box, with an × to remove it */
function Pinned({ children, onRemove, label, gold }: { children: React.ReactNode; onRemove: () => void; label: string; gold?: boolean }) {
  return (
    <span
      className={`flex items-center gap-1.5 pl-2.5 pr-1 py-1 sm:pl-2 sm:py-0.5 rounded-full ring-1 text-[12px] sm:text-[11px] ${
        gold ? "bg-amber-300/20 ring-amber-300/80 text-amber-200 font-medium shadow-[0_0_10px_rgba(252,211,77,0.35)]" : "bg-ink/10 ring-ink/15 text-foreground"
      }`}
    >
      {children}
      <button onClick={onRemove} className="tap p-0.5 rounded-full hover:bg-ink/15 text-muted-foreground hover:text-foreground" aria-label={label}>
        <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
      </button>
    </span>
  );
}

/** Smart favourites: choose a folder (or start one) and jot a note */
function FavEditor({
  name,
  folder,
  note,
  folders,
  onSave,
  onCancel,
}: {
  name: string;
  folder?: string;
  note?: string;
  folders: string[];
  onSave: (patch: { folder?: string; note?: string }) => void;
  onCancel: () => void;
}) {
  const [fo, setFo] = useState(folder ?? "");
  const [no, setNo] = useState(note ?? "");
  const input = "w-full bg-ink/5 ring-1 ring-ink/15 rounded-lg px-2.5 py-1.5 text-[13px] outline-none focus:ring-amber-300/60";
  return (
    <form
      className="mx-2 my-1 rounded-xl bg-amber-300/5 ring-1 ring-amber-300/30 p-2.5 space-y-1.5"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ folder: fo, note: no });
      }}
    >
      <div className="text-[12px] font-medium truncate">{name}</div>
      <input value={fo} onChange={(e) => setFo(e.target.value)} maxLength={30} placeholder="Folder, e.g. Morning coffee" list="stw-folders" className={input} />
      <datalist id="stw-folders">
        {folders.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      {folders.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {folders.map((x) => (
            <button
              type="button"
              key={x}
              onClick={() => setFo(x)}
              className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ${fo === x ? "ring-amber-300/60 text-amber-200" : "ring-ink/10 text-muted-foreground"}`}
            >
              {x}
            </button>
          ))}
        </div>
      )}
      <input value={no} onChange={(e) => setNo(e.target.value)} maxLength={140} placeholder="Note, e.g. Great jazz after 10pm their time" className={input} />
      <div className="flex justify-end gap-1.5 pt-0.5">
        <button type="button" onClick={onCancel} className="px-2.5 py-1 rounded-lg text-[12px] text-muted-foreground hover:text-foreground">
          Cancel
        </button>
        <button className="px-3 py-1 rounded-lg text-[12px] font-medium bg-amber-300/80 text-black hover:bg-amber-300">Save</button>
      </div>
    </form>
  );
}
