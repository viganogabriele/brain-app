#!/usr/bin/env python3
"""Example vault check: every contact should say where they work. Standard library only.

Run it from the vault's root. The script itself can live anywhere, also outside the vault."""
import pathlib
import re
import sys

ROOT = pathlib.Path.cwd()
if not (ROOT / ".brain").is_dir():
    print(f"{ROOT} is not a vault: run the check from the vault's root")
    sys.exit(2)
problems = []
for path in sorted((ROOT / "contacts").glob("*.md")):
    if path.name.startswith("_"):
        continue
    text = path.read_text(encoding="utf-8")
    if not re.search(r"^company: *\S", text, re.M):
        problems.append(f"contacts/{path.name}: no company")
for line in problems:
    print(line)
print(f"{len(problems)} problems", file=sys.stderr)
sys.exit(1 if problems else 0)
