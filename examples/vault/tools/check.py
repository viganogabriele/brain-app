#!/usr/bin/env python3
"""Example vault check: every contact should say where they work. Standard library only."""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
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
