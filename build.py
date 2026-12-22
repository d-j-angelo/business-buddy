#!/usr/bin/env python3
"""Build Business Buddy for its two homes.

  build/pkg/   the npm package (ap-business-buddy). Every teacher's copy loads it
               from jsDelivr, so a new package version updates every copy.
  build/site/  the same files plus a page that loads them from the artifact itself,
               for the owner's own copy (republished with the artifacts tools).

Usage: python3 build.py [--version 1.0.7]
The app's source stays in app/ (index.html, *.js, data/*.json).
"""
import json, re, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APP, OUT = ROOT / "app", ROOT / "build"
PKG_NAME = "ap-business-buddy"
SCRIPTS = ["charts.js", "merge.js", "sync.js", "app.js"]

def version():
    if "--version" in sys.argv:
        return sys.argv[sys.argv.index("--version") + 1]
    return json.loads((ROOT / "package.json").read_text())["version"]

def js_string(s):
    # A JSON string is a valid JS string; also keep "</script" from ever closing a tag.
    return json.dumps(s, ensure_ascii=False).replace("</", "<\\/")

def main():
    ver = version()
    page = (APP / "index.html").read_text()
    css = re.search(r"<style>(.*?)</style>", page, re.S).group(1)
    body = page.split("<body>", 1)[1].split("</body>", 1)[0]
    body = re.sub(r'\s*<script src="[^"]+"></script>', "", body).strip()
    fonts = re.findall(r'<link rel="stylesheet" href="([^"]+)">', page)

    shutil.rmtree(OUT, ignore_errors=True)
    dist = OUT / "pkg" / "dist"
    dist.mkdir(parents=True)

    (dist / "ui.js").write_text("window.BB_UI = " + json.dumps({"css": css, "html": body, "fonts": fonts}, ensure_ascii=False).replace("</", "<\\/") + ";\n")
    fw = json.loads((APP / "data" / "framework.json").read_text())
    pr = json.loads((APP / "data" / "projects.json").read_text())
    (dist / "data.js").write_text("window.BB_DATA = " + json.dumps({"fw": fw, "projects": pr}, ensure_ascii=False).replace("</", "<\\/") + ";\n")
    for f in SCRIPTS:
        shutil.copy(APP / f, dist / f)
    boot = (ROOT / "boot.js").read_text().replace("__VERSION__", ver).replace("__FILES__", json.dumps(["data.js"] + SCRIPTS))
    (dist / "boot.js").write_text(boot)

    pkg = json.loads((ROOT / "package.json").read_text())
    pkg["version"] = ver
    (OUT / "pkg" / "package.json").write_text(json.dumps(pkg, indent=2) + "\n")
    shutil.copy(ROOT / "README.md", OUT / "pkg" / "README.md")

    site = OUT / "site"
    shutil.copytree(dist, site)
    (site / "index.html").write_text((ROOT / "shell" / "index.html").read_text().replace(
        f"https://cdn.jsdelivr.net/npm/{PKG_NAME}@1/dist/boot.js", "boot.js"))
    print(f"Built {PKG_NAME} {ver}: build/pkg (npm) and build/site (owner's artifact)")

if __name__ == "__main__":
    main()
