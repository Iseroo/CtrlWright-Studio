"""Summarise a kicad-cli DRC/ERC JSON report: counts per type plus the first few of each."""
import json, sys, collections
rep = json.load(open(sys.argv[1], encoding="utf-8"))
limit = int(sys.argv[2]) if len(sys.argv) > 2 else 4
groups = collections.defaultdict(list)
for key in ("violations", "unconnected_items", "schematic_parity"):
    for v in rep.get(key, []):
        groups[(key, v.get("severity"), v.get("type"))].append(v)
for sheet in rep.get("sheets", []):
    for v in sheet.get("violations", []):
        groups[("erc", v.get("severity"), v.get("type"))].append(v)
if not groups:
    print("clean: no violations")
for (key, sev, typ), items in sorted(groups.items()):
    print(f"[{key}] {sev} {typ}: {len(items)}")
    for v in items[:limit]:
        where = "; ".join(f"{i.get('description','')} @({i.get('pos',{}).get('x',0):.2f},{i.get('pos',{}).get('y',0):.2f})" for i in v.get("items", []))
        print("    ", v.get("description", ""), "|", where)
