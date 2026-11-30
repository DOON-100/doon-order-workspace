"""Build/verify an initialized distribution database, never a working user database."""
import hashlib
from contextlib import closing
import json
from pathlib import Path, PurePosixPath
import re
import sqlite3
import sys
import tempfile
import zipfile

FORMAT = "doon-portable-seed-v1"
IDENTITY = "内置初始化"
EMPTY = {"sources", "price_records", "material_sources", "material_records", "order_draft_versions", "order_exports"}
SEEDED = {"coding_rule_sources", "coding_rules", "export_templates", "product_names", "lens_name_rules", "order_loss_standards"}
TOP = {"DoonWorkbench.exe", "使用说明.txt", "data/portable-seed.json"}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def database(path, strict_identity=True):
    with closing(sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or db.execute("PRAGMA foreign_key_check").fetchall():
            raise ValueError("Seed database failed integrity verification")
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if tables - (EMPTY | SEEDED | {"sqlite_sequence"}) or not (EMPTY | SEEDED) <= tables:
            raise ValueError("Unexpected seed database schema")
        counts = {name: db.execute('SELECT count(*) FROM "' + name + '"').fetchone()[0] for name in EMPTY | SEEDED}
        if any(counts[name] for name in EMPTY) or any(not counts[name] for name in SEEDED):
            raise ValueError("Portable seed must contain rules, not orders, prices, materials or history")
        if counts["coding_rule_sources"] != 1 or counts["order_loss_standards"] != 1:
            raise ValueError("Ambiguous bundled rule versions")
        if {r[0] for r in db.execute("SELECT kind FROM export_templates")} != {"sales", "material", "moni:sales", "moni:material"} or counts["export_templates"] != 4:
            raise ValueError("Portable seed requires both accounts and all four templates")
        for table in EMPTY | SEEDED:
            columns = [r[1] for r in db.execute('PRAGMA table_info("' + table + '")')]
            for row in db.execute('SELECT * FROM "' + table + '"'):
                for column, value in zip(columns, row):
                    if isinstance(value, str) and re.search(r"(?i)(?:[a-z]:[\\/]|\\\\[^\\]+\\)", value):
                        raise ValueError("Machine-specific path in seed: " + table + "." + column)
                    if strict_identity and column == "actor" and value != IDENTITY:
                        raise ValueError("Build-machine identity cannot enter the portable seed")
        refs = set()
        for table, column, folder, extension in (("coding_rule_sources", "hash", "originals", "xlsx"), ("export_templates", "hash", "templates", "xlsx"), ("product_names", "source_hash", "rules-source", "json"), ("lens_name_rules", "source_hash", "rules-source", "json"), ("order_loss_standards", "hash", "rules-source", "xlsx")):
            for (digest,) in db.execute('SELECT DISTINCT "' + column + '" FROM "' + table + '"'):
                if not re.fullmatch(r"[a-f0-9]{64}", digest):
                    raise ValueError("Invalid bundled source reference")
                refs.add("data/" + folder + "/" + digest + "." + extension)
        return counts, refs


def seal(root):
    root = Path(root)
    dbpath = root / "data/prices.sqlite3"
    database(dbpath, strict_identity=False)
    with closing(sqlite3.connect(dbpath)) as db:
        # Only a freshly initialized, business-empty staging database reaches here.
        db.execute("UPDATE order_loss_standards SET actor=?", (IDENTITY,))
        db.commit()
        db.execute("PRAGMA temp_store=MEMORY")
        db.execute("VACUUM")
    counts, refs = database(dbpath)
    files = {p.relative_to(root).as_posix(): sha(p.read_bytes()) for p in (root / "data").rglob("*") if p.is_file()}
    if set(files) != refs | {"data/prices.sqlite3"}:
        raise ValueError("Unexpected files in initialized data")
    for name in refs:
        if Path(name).stem != files[name]:
            raise ValueError("Bundled source hash mismatch")
    metadata = {"format": FORMAT, "exe_sha256": sha((root / "DoonWorkbench.exe").read_bytes()), "files": files, "rows": counts}
    (root / "data/portable-seed.json").write_text(json.dumps(metadata, ensure_ascii=False, sort_keys=True, indent=2), encoding="utf-8")
    return metadata


def verify(archive, expected_exe=None):
    archive = Path(archive)
    with zipfile.ZipFile(archive) as bundle:
        infos = bundle.infolist()
        names = [i.filename for i in infos]
        if len(names) != len(set(names)) or len(names) > 100 or sum(i.file_size for i in infos) > 64 * 1024 * 1024:
            raise ValueError("Invalid portable archive inventory")
        for item in infos:
            path = PurePosixPath(item.filename)
            if path.is_absolute() or ".." in path.parts or "\\" in item.filename or ":" in item.filename or item.is_dir() or (item.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError("Unsafe portable archive path")
        metadata = json.loads(bundle.read("data/portable-seed.json"))
        if metadata["format"] != FORMAT or set(names) != set(metadata["files"]) | TOP:
            raise ValueError("Portable package is missing initialized data or contains extra files")
        actual_exe = sha(bundle.read("DoonWorkbench.exe"))
        if actual_exe != metadata["exe_sha256"] or expected_exe and actual_exe != expected_exe:
            raise ValueError("Portable executable does not match the release")
        for name, digest in metadata["files"].items():
            if sha(bundle.read(name)) != digest:
                raise ValueError("Portable data changed after initialization")
        with tempfile.TemporaryDirectory(prefix="seed-check-", dir=archive.parent) as temporary:
            database_path = Path(temporary) / "seed.sqlite3"
            database_path.write_bytes(bundle.read("data/prices.sqlite3"))
            counts, refs = database(database_path)
        if counts != metadata["rows"] or set(metadata["files"]) != refs | {"data/prices.sqlite3"}:
            raise ValueError("Seed manifest does not match the database")
        for name in refs:
            if Path(name).stem != metadata["files"][name]:
                raise ValueError("Archived rule or template does not match its reference")
        return {"verified": True, "format": FORMAT, "exe_sha256": actual_exe, "files": len(names), "rows": counts}


if __name__ == "__main__":
    if sys.argv[1] == "seal":
        seal(Path(sys.argv[2]))
    elif sys.argv[1] == "verify":
        print(json.dumps(verify(Path(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else None)))
    else:
        raise ValueError("Unknown portable-data operation")
