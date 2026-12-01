"""Synthetic regression checks for seeded portable packages and release rollback."""
from contextlib import closing
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import types
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
import zipfile

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("portable_data", HERE / "portable-data.py")
seed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seed)


def fixture(root):
    (root / "data").mkdir()
    (root / "DoonWorkbench.exe").write_bytes(b"synthetic executable")
    (root / "使用说明.txt").write_text("synthetic readme", encoding="utf-8")
    with closing(sqlite3.connect(root / "data/prices.sqlite3")) as db:
        for name in seed.EMPTY:
            db.execute('CREATE TABLE "' + name + '"(payload TEXT)')
        db.execute("CREATE TABLE coding_rule_sources(hash TEXT)")
        db.execute("CREATE TABLE coding_rules(payload TEXT)")
        db.execute("INSERT INTO coding_rules VALUES('{}')")
        db.execute("CREATE TABLE export_templates(kind TEXT,hash TEXT)")
        db.execute("CREATE TABLE product_names(source_hash TEXT)")
        db.execute("CREATE TABLE lens_name_rules(source_hash TEXT)")
        db.execute("CREATE TABLE order_loss_standards(hash TEXT,actor TEXT)")
        def resource(folder, extension, label):
            data = label.encode()
            digest = seed.sha(data)
            path = root / "data" / folder / (digest + "." + extension)
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(data)
            return digest
        db.execute("INSERT INTO coding_rule_sources VALUES(?)", (resource("originals", "xlsx", "synthetic coding"),))
        for kind in ("sales", "material", "moni:sales", "moni:material"):
            db.execute("INSERT INTO export_templates VALUES(?,?)", (kind, resource("templates", "xlsx", "synthetic " + kind)))
        db.execute("INSERT INTO product_names VALUES(?)", (resource("rules-source", "json", "synthetic names"),))
        db.execute("INSERT INTO lens_name_rules VALUES(?)", (resource("rules-source", "json", "synthetic lenses"),))
        db.execute("INSERT INTO order_loss_standards VALUES(?,?)", (resource("rules-source", "xlsx", "synthetic loss"), "SYNTHETIC-PC\\builder"))
        db.commit()


def archive(root, path):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as bundle:
        for item in root.rglob("*"):
            if item.is_file():
                bundle.write(item, item.relative_to(root).as_posix())


class PortableTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="portable-test-")
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.root = self.base / "payload"
        self.root.mkdir()
        fixture(self.root)

    def package(self):
        seed.seal(self.root)
        path = self.base / "ready.zip"
        archive(self.root, path)
        return path

    def test_initialized_data_and_neutral_identity(self):
        result = seed.verify(self.package())
        self.assertTrue(result["verified"])
        self.assertEqual(result["rows"]["export_templates"], 4)
        with closing(sqlite3.connect(self.root / "data/prices.sqlite3")) as db:
            self.assertEqual(db.execute("SELECT actor FROM order_loss_standards").fetchone()[0], seed.IDENTITY)

    def test_reject_working_database_without_modifying_it(self):
        path = self.root / "data/prices.sqlite3"
        with closing(sqlite3.connect(path)) as db:
            db.execute("INSERT INTO order_draft_versions VALUES('synthetic private order')")
            db.commit()
        before = path.read_bytes()
        with self.assertRaises(ValueError):
            seed.seal(self.root)
        self.assertEqual(path.read_bytes(), before)

    def test_reject_machine_paths(self):
        with closing(sqlite3.connect(self.root / "data/prices.sqlite3")) as db:
            db.execute("UPDATE coding_rules SET payload=?", ('C:\\synthetic-machine\\private.xlsx',))
            db.commit()
        with self.assertRaises(ValueError):
            seed.seal(self.root)

    def test_reject_missing_rule_archive(self):
        next((self.root / "data/originals").iterdir()).unlink()
        with self.assertRaises((ValueError, FileNotFoundError)):
            seed.seal(self.root)

    def test_reject_changed_package_data(self):
        self.package()
        (self.root / "data/prices.sqlite3").write_bytes(b"synthetic corruption")
        broken = self.base / "broken.zip"
        archive(self.root, broken)
        with self.assertRaises(ValueError):
            seed.verify(broken)

    def test_reject_extra_private_file(self):
        ready = self.package()
        with zipfile.ZipFile(ready, "a") as bundle:
            bundle.writestr("data/private-order.xlsx", "synthetic private attachment")
        with self.assertRaises(ValueError):
            seed.verify(ready)

    def test_reject_traversal(self):
        ready = self.package()
        with zipfile.ZipFile(ready, "a") as bundle:
            bundle.writestr("../synthetic.txt", "synthetic")
        with self.assertRaises(ValueError):
            seed.verify(ready)

    def test_expected_executable_hash(self):
        with self.assertRaises(ValueError):
            seed.verify(self.package(), "0" * 64)

    def test_remove_old_desktop_releases_after_publish(self):
        with patch.dict(sys.modules, {"fcntl": types.SimpleNamespace()}):
            module_spec = importlib.util.spec_from_file_location("publisher", HERE / "publish-remote.py")
            publisher = importlib.util.module_from_spec(module_spec)
            module_spec.loader.exec_module(publisher)
        staging = self.base / "tmp"
        modern = self.base / "modern"
        legacy = self.base / "legacy"
        for folder in (staging, modern, legacy):
            folder.mkdir()
        config = {"releaseDirectory": str(modern), "legacyManifest": str(legacy / "desktop-latest.json"), "promoteLegacy": True}

        def make_stage(number, version, settings):
            path = staging / ("doon-workbench-release-" + str(number) * 32)
            path.mkdir()
            (path / "latest.json").write_text(json.dumps({"version": version}))
            (path / "context.json").write_text(json.dumps({"config": settings}))
            (path / "new.exe").write_bytes(b"synthetic staged binary")
            return path

        current = make_stage(1, "0.13.24", config)
        old = make_stage(2, "0.13.7", config)
        other = make_stage(3, "0.13.7", dict(config, releaseDirectory="/var/www/other"))
        incoming = make_stage(4, "0.13.25", config)
        retired = [
            modern / "DoonWorkbench-0.13.7.exe",
            legacy / "doon-workbench-0.12.8-portable-with-catalogs.zip",
            legacy / ("doon-workbench-0.13.22-ready-" + "a" * 64 + ".zip"),
        ]
        kept = [
            modern / "DoonWorkbench-0.13.24.exe",
            modern / "DoonWorkbench-0.13.25.exe",
            legacy / "desktop-latest.json",
            legacy / "other-workbench-0.13.7.exe",
            legacy / ("doon-workbench-0.13.24-ready-" + "a" * 64 + ".zip"),
        ]
        for path in retired + kept:
            path.write_bytes(b"synthetic published file")
        with patch.object(publisher, "STAGING_ROOT", staging):
            self.assertEqual(publisher.prune_releases(current, config, "0.13.24"),
                             {"oldFilesRemoved": 3, "oldStagesRemoved": 1})
        self.assertTrue(all(not path.exists() for path in retired + [current, old]))
        self.assertTrue(all(path.exists() for path in kept + [other, incoming]))

    def test_failed_publish_restores_zip_and_exe_pointers(self):
        with patch.dict(sys.modules, {"fcntl": types.SimpleNamespace()}):
            module_spec = importlib.util.spec_from_file_location("publisher", HERE / "publish-remote.py")
            publisher = importlib.util.module_from_spec(module_spec)
            module_spec.loader.exec_module(publisher)
        stage = self.base / "stage"
        modern = self.base / "modern"
        legacy_dir = self.base / "legacy"
        for folder in (stage, modern, legacy_dir):
            folder.mkdir()
        old = {"format": "doon-kingdee-workbench-update-v1", "version": "1.2.2", "file": "DoonWorkbench-1.2.2.exe"}
        old_legacy = dict(old, format="doon-workbench-update-v1", file="doon-workbench-1.2.2-windows-x64.exe")
        new_bytes = b"synthetic newer executable"
        new = {"format": old["format"], "version": "1.2.3", "file": "DoonWorkbench-1.2.3.exe", "sha256": seed.sha(new_bytes), "bytes": len(new_bytes), "portable": {"file": "synthetic-new-ready.zip"}}
        site = self.base / "site.conf"
        site.write_text("synthetic configuration")
        legacy_manifest = legacy_dir / "desktop-latest.json"
        legacy_manifest.write_text(json.dumps(old_legacy))
        (modern / "latest.json").write_text(json.dumps(old))
        (modern / "DoonWorkbench.exe").write_text(old["file"])
        (legacy_dir / "DoonWorkbench.exe").write_text(old_legacy["file"])
        (legacy_dir / "DoonWorkbench-portable.zip").write_text("synthetic-old-ready.zip")
        config = {"origin": "https://synthetic.invalid/updates/", "canonicalOrigin": "https://synthetic.invalid/desktop-updates/", "releaseDirectory": str(modern), "nginxSite": str(site), "legacyManifest": str(legacy_manifest), "promoteLegacy": True}
        (stage / "context.json").write_text(json.dumps({"config": config, "legacyHash": publisher.digest(legacy_manifest), "previousPortable": "synthetic-old-ready.zip"}))
        (stage / "latest.json").write_text(json.dumps(new))
        (stage / "new.exe").write_bytes(new_bytes)
        (stage / "legacy.before").write_bytes(legacy_manifest.read_bytes())
        (stage / "nginx.before").write_bytes(site.read_bytes())
        def fake_symlink(target, link):
            Path(link).write_text(target)
        with patch.object(publisher, "validate", return_value=urlsplit(config["origin"])), patch.object(publisher, "check_portable", return_value=stage / "portable.zip"), patch.object(publisher, "prepare_legacy", return_value=dict(new, format="doon-workbench-update-v1")), patch.object(publisher, "configure", return_value=False), patch.object(publisher.os, "symlink", side_effect=fake_symlink), patch.object(publisher.os, "readlink", side_effect=lambda p: Path(p).read_text()), patch.object(publisher, "get", side_effect=OSError("synthetic HTTPS failure")), patch.object(publisher.time, "sleep"):
            with self.assertRaises(OSError):
                publisher.publish_locked(stage)
        self.assertEqual(json.loads(legacy_manifest.read_text()), old_legacy)
        self.assertEqual(json.loads((modern / "latest.json").read_text()), old)
        self.assertEqual((legacy_dir / "DoonWorkbench-portable.zip").read_text(), "synthetic-old-ready.zip")
        self.assertEqual((legacy_dir / "DoonWorkbench.exe").read_text(), old_legacy["file"])
        self.assertEqual((modern / "DoonWorkbench.exe").read_text(), old["file"])


if __name__ == "__main__":
    unittest.main()
