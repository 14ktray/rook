"""Copies the source to a clean folder ready for GitHub, and stops if anything personal is in it.

python tools/export.py <new folder> [extra words that must not appear...]
"""
import os, re, shutil, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.abspath(sys.argv[1])
user = os.environ.get("USERNAME", "")
words = [w for w in [user, *sys.argv[2:]] if len(w) > 2]
KEEP = {".cs", ".js", ".css", ".html", ".png", ".ico", ".ttf", ".txt", ".md", ".mjs", ".ps1", ".py", ".csproj", ".yml", ".jpg"}
SKIP = {"bin", "obj", "dist", "release", ".git", "server"}

os.makedirs(out, exist_ok=True)
n = 0
for d, dirs, files in os.walk(root):
    dirs[:] = [x for x in dirs if x not in SKIP]
    for f in files:
        if os.path.splitext(f)[1].lower() not in KEEP and f not in ("LICENSE", ".gitignore"):
            continue
        src = os.path.join(d, f)
        rel = os.path.relpath(src, root)
        dst = os.path.join(out, "Rook.csproj" if rel.endswith(".csproj") else rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst)
        n += 1

bad = []
for d, dirs, files in os.walk(out):
    dirs[:] = [x for x in dirs if x != ".git"]
    for f in files:
        p = os.path.join(d, f)
        data = open(p, "rb").read()
        for w in words:
            if w.lower().encode() in data.lower() or w.lower().encode("utf-16le") in data.lower():
                bad.append((p, w))
        for pat in (rb"[A-Za-z0-9._-]{3,}@(gmail|outlook|hotmail|yahoo|icloud)\.", rb"-----BEGIN [A-Z ]*PRIVATE KEY", rb"C:\\+Users\\+(?!Public)\w+", rb"gh[pousr]_[A-Za-z0-9]{20}", rb"\b7656119\d{10}\b"):
            m = re.search(pat, data)
            # 76561197960265728 is Steam's public offset for everyone's ID, not a person.
            if m and m.group() != b"76561197960265728":
                bad.append((p, m.group().decode("latin1")))
print(n, "files in", out)
for b in bad:
    print("PERSONAL:", *b)
sys.exit(1 if bad else 0)
