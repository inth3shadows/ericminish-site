#!/usr/bin/env python3
"""Derive each asset's cache-bust from the asset's own hash.

Run before every deploy. Nothing enforces the manual bump, and shipping a
changed file behind an unchanged ?v= means returning visitors, and Cloudflare's
edge cache (max-age 4 hours), keep the old copy -- which has already happened
with the stylesheet and with the header mark.
"""
import hashlib, pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ["site.css", "mark.svg", "favicon.svg", "og.png",
          "shots/codegraph.webp", "shots/terse.webp", "shots/flight-recorder.webp",
          "shots/runecho.webp", "shots/secret-broker.webp"]

tags = {name: hashlib.sha256((root / "assets" / name).read_bytes()).hexdigest()[:8] for name in ASSETS}

changed = 0
for page in root.rglob("*.html"):
    text = page.read_text()
    new = text
    for name, tag in tags.items():
        new = re.sub(rf"/assets/{re.escape(name)}(\?v=[0-9a-z]+)?(?=[\"'])", f"/assets/{name}?v={tag}", new)
    if new != text:
        page.write_text(new)
        changed += 1

print(", ".join(f"{n} -> v={t}" for n, t in tags.items()) + f" ({changed} page(s) updated)")
sys.exit(0)
