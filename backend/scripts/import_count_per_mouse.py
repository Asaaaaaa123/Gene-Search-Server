#!/usr/bin/env python3
"""Import the "Count per mouse" sheet of ChemoTox organ workbooks into backend/data/count_per_mouse/.

Each organ workbook has a GSA sheet (the statistics backend/data/<Organ>.xlsx already holds) and a
count sheet with one column per mouse, named like kidney_control_m3 or kidney_10mg_m1: control means
not treated, 10mg means oxaliplatin 10 mg/kg, m<n> is the mouse number. A mouse without a column has
no data (its RNA degraded).

For each workbook this writes backend/data/count_per_mouse/<Organ>.csv: a Gene_symbol column, then
control_m<n> and 10mg_m<n> columns. server.py loads these at startup and adds them to ChemoTox Explore.
The organ comes from the workbook's file name, matched to an existing backend/data/<Organ>.xlsx
("Bone_marrow (1).xlsx" -> BoneMarrow, "Kidney.xlsx" -> Kidneys); --organ sets it explicitly.

Some gene names occur on more than one row (different Ensembl genes, or "." for unnamed ones). The
site shows the first row of backend/data/<Organ>.xlsx for a name, so the count row kept is the one
whose GSA p-value matches that row.

Usage:
    python backend/scripts/import_count_per_mouse.py "Heart.xlsx" "Kidney.xlsx" ...
    python backend/scripts/import_count_per_mouse.py --organ Kidneys "kidney counts.xlsx"
"""
from __future__ import annotations

import argparse
import math
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pandas as pd

BACKEND = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = BACKEND / "data"
OUT_SUBDIR = "count_per_mouse"
GROUP_ORDER = ("control", "10mg")


def _organ_key(name: str) -> str:
    """'Bone_marrow (1)' and 'BoneMarrow' -> 'bonemarrow'; 'Kidneys' and 'kidney' -> 'kidney'."""
    name = re.sub(r"\s*\(\d+\)$", "", name.strip())
    return re.sub(r"[^a-z0-9]", "", name.lower()).rstrip("s")


def _parse_sample(column: str) -> Optional[Tuple[str, int]]:
    """'heart_control_m3' / 'drg_m3_control' / 'bone_marrow_contol_m3' -> ('control', 3)."""
    tokens = re.split(r"[_\s]+", str(column).strip().lower())
    mouse = next((int(t[1:]) for t in tokens if re.fullmatch(r"m\d+", t)), None)
    if any(re.fullmatch(r"10mg(kg)?", t) for t in tokens):
        group = "10mg"
    elif any(re.fullmatch(r"contr?ol", t) for t in tokens):
        group = "control"
    else:
        group = None
    if mouse is None or group is None:
        return None
    return group, mouse


def _find_col(df: pd.DataFrame, prefix: str) -> Optional[str]:
    for col in df.columns:
        if str(col).lower().replace(" ", "").startswith(prefix):
            return col
    return None


def _shown_p_values(current_xlsx: Path) -> Dict[str, float]:
    """P-value of the row the site shows for each gene symbol (the first one in the current table)."""
    df = pd.read_excel(current_xlsx, keep_default_na=False, na_values=[""])
    out: Dict[str, float] = {}
    for sym, p in zip(df["Gene_symbol"].astype(str).str.strip(), df["P_value_10_mgkg_vs_control"]):
        if sym and sym not in out:
            out[sym] = pd.to_numeric(p, errors="coerce")
    return out


def import_workbook(path: Path, organ: str, data_dir: Path) -> Path:
    book = pd.ExcelFile(path)
    count_sheets = [s for s in book.sheet_names if "count" in s.lower()]
    if len(count_sheets) != 1:
        raise SystemExit(f"{path.name}: expected one sheet named like 'Count per mouse', found {book.sheet_names}")
    counts = book.parse(count_sheets[0], keep_default_na=False, na_values=[""])
    key_col = counts.columns[0]
    keys = counts[key_col].astype(str).str.strip()

    samples: Dict[Tuple[str, int], str] = {}
    for col in counts.columns[1:]:
        parsed = _parse_sample(col)
        if parsed is None:
            raise SystemExit(f"{path.name}: cannot read group and mouse from column {col!r}")
        if parsed in samples:
            raise SystemExit(f"{path.name}: columns {samples[parsed]!r} and {col!r} are the same mouse")
        samples[parsed] = col
    ordered = sorted(samples, key=lambda gm: (GROUP_ORDER.index(gm[0]), gm[1]))

    # Rows to keep: one per gene name; duplicates resolved against the row the site shows.
    rows: Dict[str, List[int]] = {}
    for i, key in enumerate(keys):
        if key:
            rows.setdefault(key, []).append(i)
    keep = {key: idx[0] for key, idx in rows.items()}
    dups = {key: idx for key, idx in rows.items() if len(idx) > 1}
    if dups:
        gsa = book.parse(book.sheet_names[0], keep_default_na=False, na_values=[""])
        name_col, p_col = _find_col(gsa, "genename"), _find_col(gsa, "p-value(")
        current_xlsx = data_dir / f"{organ}.xlsx"
        aligned = (
            name_col is not None
            and p_col is not None
            and len(gsa) == len(counts)
            and (gsa[name_col].astype(str).str.strip().values == keys.values).all()
        )
        shown = _shown_p_values(current_xlsx) if aligned and current_xlsx.is_file() else {}
        gsa_p = pd.to_numeric(gsa[p_col], errors="coerce") if aligned else None
        for key, idx in dups.items():
            target = shown.get(key)
            match: List[int] = []
            if gsa_p is not None and target is not None and not math.isnan(target):
                match = [i for i in idx if math.isclose(gsa_p.iat[i], target, rel_tol=1e-9)]
            keep[key] = match[0] if match else idx[0]
            how = "matched the shown p-value" if match else "kept the first (no p-value match)"
            print(f"  {key!r} is on {len(idx)} rows: {how}")

    out = pd.DataFrame({"Gene_symbol": list(keep)})
    picked = list(keep.values())
    for group, mouse in ordered:
        out[f"{group}_m{mouse}"] = pd.to_numeric(counts[samples[(group, mouse)]].iloc[picked], errors="coerce").values

    out_dir = data_dir / OUT_SUBDIR
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{organ}.csv"
    out.to_csv(out_path, index=False, lineterminator="\n", encoding="utf-8")

    top = max(m for _, m in ordered)
    for group in GROUP_ORDER:
        mice = [m for g, m in ordered if g == group]
        absent = [f"m{m}" for m in range(1, top + 1) if m not in mice]
        note = f" (no data: {', '.join(absent)})" if absent else ""
        print(f"  {group}: {', '.join(f'm{m}' for m in mice) or 'none'}{note}")
    print(f"  wrote {len(out)} genes -> {out_path}")
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("workbooks", nargs="+", type=Path)
    parser.add_argument("--organ", help="organ name to use (one workbook only); must match backend/data/<Organ>.xlsx")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    args = parser.parse_args()

    if args.organ and len(args.workbooks) != 1:
        parser.error("--organ works with a single workbook")
    organs = {_organ_key(p.stem): p.stem for p in args.data_dir.glob("*.xlsx")}

    for path in args.workbooks:
        if not path.is_file():
            sys.exit(f"Not found: {path}")
        organ = args.organ or organs.get(_organ_key(path.stem))
        if not organ:
            sys.exit(f"{path.name}: no matching organ in {args.data_dir} ({', '.join(sorted(organs.values()))}); pass --organ")
        print(f"{path.name} -> {organ}")
        import_workbook(path, organ, args.data_dir)


if __name__ == "__main__":
    main()
