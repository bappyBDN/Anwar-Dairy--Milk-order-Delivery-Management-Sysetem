// The managed lists behind the Production Head records: products, sales channels, expense
// categories, projects, herd groups and crops. Adding a name here makes it selectable everywhere; renaming it renames every
// record that uses it (records hold the id, not the text). A name in use can't be removed.
import { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useProductionHead } from "@/context/production-head";
import { LOOKUP_LIST_LABELS, type LookupItem, type LookupList } from "@/lib/production-head";

export function LookupLists() {
  const {
    products,
    channels,
    categories,
    herdGroups,
    crops,
    collections,
    expenses,
    herdCounts,
    landPlots,
    projects,
    sales,
    outputs,
    vouchers,
    funds,
    herdMovements,
    silageSites,
  } = useProductionHead();

  const usage = useMemo(() => {
    const count = (ids: number[]) => {
      const map = new Map<number, number>();
      for (const id of ids) map.set(id, (map.get(id) ?? 0) + 1);
      return map;
    };
    return {
      products: count([
        ...collections.map((c) => c.productId),
        ...sales.map((x) => x.productId),
        ...outputs.map((o) => o.productId),
        ...vouchers.flatMap((v) => (v.productId ? [v.productId] : [])),
      ]),
      channels: count([...collections.map((c) => c.channelId), ...sales.map((x) => x.channelId)]),
      categories: count([
        ...expenses.map((e) => e.categoryId),
        ...vouchers.map((v) => v.categoryId),
      ]),
      projects: count([
        ...vouchers.map((v) => v.projectId),
        ...funds.flatMap((f) => (f.projectId ? [f.projectId] : [])),
      ]),
      herdGroups: count([
        ...herdCounts.map((h) => h.groupId),
        ...herdMovements.flatMap((mv) => mv.changes.map((c) => c.groupId)),
      ]),
      // Crops are stored by name on the plot; count plots that grow or plan each one.
      crops: count(
        landPlots
          .flatMap((p) =>
            [...new Set([...p.crops, ...p.plans.map((x) => x.crop)])].flatMap(
              (name) => crops.find((c) => c.name === name)?.id ?? [],
            ),
          )
          .concat(silageSites.flatMap((x) => (x.cropId ? [x.cropId] : []))),
      ),
    } satisfies Record<LookupList, Map<number, number>>;
  }, [
    collections,
    expenses,
    herdCounts,
    landPlots,
    crops,
    sales,
    outputs,
    vouchers,
    funds,
    herdMovements,
    silageSites,
  ]);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <ListCard list="products" items={products} usage={usage.products} />
      <ListCard list="channels" items={channels} usage={usage.channels} />
      <ListCard list="categories" items={categories} usage={usage.categories} />
      <ListCard list="projects" items={projects} usage={usage.projects} />
      <ListCard list="herdGroups" items={herdGroups} usage={usage.herdGroups} />
      <ListCard list="crops" items={crops} usage={usage.crops} />
    </div>
  );
}

function ListCard({
  list,
  items,
  usage,
}: {
  list: LookupList;
  items: LookupItem[];
  usage: Map<number, number>;
}) {
  const { saveLookup, deleteLookup } = useProductionHead();
  const { title, singular } = LOOKUP_LIST_LABELS[list];
  const max = list === "categories" ? 120 : 60;
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function add() {
    const name = draft.trim();
    if (!name) return;
    setBusy(true);
    try {
      if (await saveLookup(list, name)) setDraft("");
    } finally {
      setBusy(false);
    }
  }

  async function rename() {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return;
    setBusy(true);
    try {
      if (await saveLookup(list, name, editing.id)) setEditing(null);
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: LookupItem) {
    if (!window.confirm(`Remove the ${singular} “${item.name}”?`)) return;
    setBusy(true);
    try {
      await deleteLookup(list, item.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col rounded-xl border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <p className="font-display text-base font-bold">{title}</p>
        <p className="text-xs text-muted-foreground">{items.length} in the list</p>
      </div>
      <ul className="max-h-80 flex-1 divide-y divide-border/60 overflow-y-auto text-sm">
        {items.map((item) => {
          const used = usage.get(item.id) ?? 0;
          if (editing?.id === item.id) {
            return (
              <li key={item.id} className="flex items-center gap-2 px-4 py-2">
                <Input
                  autoFocus
                  className="h-8"
                  maxLength={max}
                  value={editing.name}
                  aria-label={`New name for ${item.name}`}
                  onChange={(e) => setEditing({ id: item.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void rename();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
                <Button
                  size="sm"
                  disabled={busy || !editing.name.trim()}
                  onClick={() => void rename()}
                >
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </li>
            );
          }
          return (
            <li key={item.id} className="flex items-center gap-2 px-4 py-2">
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {used} {used === 1 ? "record" : "records"}
              </span>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={`Rename ${item.name}`}
                onClick={() => setEditing({ id: item.id, name: item.name })}
              >
                <Pencil className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 text-destructive"
                disabled={busy || used > 0}
                title={used > 0 ? "In use: rename it instead" : undefined}
                aria-label={`Remove ${item.name}`}
                onClick={() => void remove(item)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-2 border-t border-border px-4 py-3">
        <Input
          className="h-8"
          maxLength={max}
          placeholder={`New ${singular}`}
          value={draft}
          aria-label={`New ${singular}`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
        />
        <Button size="sm" disabled={busy || !draft.trim()} onClick={() => void add()}>
          <Plus className="size-4" />
          Add
        </Button>
      </div>
    </div>
  );
}
