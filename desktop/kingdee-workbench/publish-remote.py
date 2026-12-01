"""Publish desktop binaries and a clean seed package, never open live app data."""
import hashlib
import importlib.util
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from urllib.parse import urlsplit


STAGING_ROOT = Path("/tmp")
STAGE_NAME = re.compile(r"doon-workbench-release-[a-f0-9]{32}")
RELEASE_FILE = re.compile(
    r"(?:DoonWorkbench|doon-workbench)-(\d+\.\d+\.\d+)"
    r"(?:\.exe|-windows-x64\.exe|-portable(?:-with-catalogs)?\.zip|-ready-[a-f0-9]{64}\.zip)"
)


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def atomic(path, data, mode=0o644):
    temporary = path.with_name(path.name + "." + str(time.time_ns()))
    with temporary.open("xb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.chmod(mode)
    os.replace(temporary, path)


def validate(config):
    for key in ("releaseDirectory", "nginxSite", "legacyManifest"):
        path = config[key]
        if not re.fullmatch(r"/[A-Za-z0-9_./-]+", path) or any(p in (".", "..") for p in path.split("/")):
            raise ValueError("Invalid server path: " + key)
    if not config["releaseDirectory"].startswith("/var/www/"):
        raise ValueError("Desktop release files require a dedicated web directory")
    origin = urlsplit(config["origin"])
    if origin.scheme != "https" or origin.username or origin.password or origin.query or origin.fragment or not origin.path.endswith("/"):
        raise ValueError("Invalid HTTPS release origin")
    if not re.fullmatch(r"/[a-z0-9-]+/", origin.path):
        raise ValueError("A separate desktop release URL prefix is required")
    return origin


def setup(config, stage):
    validate(config)
    stage.mkdir(mode=0o700, parents=False, exist_ok=False)
    site = Path(config["nginxSite"])
    legacy = Path(config["legacyManifest"])
    if not site.is_file() or not legacy.is_file():
        raise ValueError("Existing server or legacy release manifest is missing")
    (stage / "nginx.before").write_bytes(site.read_bytes())
    legacy_hash = digest(legacy)
    (stage / "legacy.before").write_bytes(legacy.read_bytes())
    portable = legacy.parent / "DoonWorkbench-portable.zip"
    previous_portable = None
    if config.get("promoteLegacy"):
        if not portable.is_symlink() or not re.fullmatch(r"[A-Za-z0-9_.-]+\.zip", os.readlink(portable)):
            raise ValueError("Existing portable download pointer is not a safe release link")
        previous_portable = os.readlink(portable)
    (stage / "context.json").write_text(json.dumps({"config": config, "legacyHash": legacy_hash, "previousPortable": previous_portable}), encoding="utf-8")
    print(json.dumps({"stage": str(stage), "legacyHash": legacy_hash, "ready": True}))


def configure(site, config, legacy=None):
    origin = validate(config)
    prefix = origin.path.rstrip("/")
    directory = config["releaseDirectory"]
    marker = "# DOON sales-order workbench update channel"
    snippet = "\n" + "\n".join([
        "    " + marker,
        f"    location = {prefix}/latest.json {{ alias {directory}/latest.json; default_type application/json; add_header Cache-Control \"no-store\" always; }}",
        f"    location = {prefix}/DoonWorkbench.exe {{ alias {directory}/DoonWorkbench.exe; default_type application/octet-stream; add_header Cache-Control \"no-store\" always; }}",
        f"    location ~ ^{prefix}/(DoonWorkbench-[0-9]+\\.[0-9]+\\.[0-9]+\\.exe)$ {{ alias {directory}/$1; default_type application/octet-stream; add_header Cache-Control \"no-store\" always; }}",
        f"    location {prefix}/ {{ return 404; }}",
        "",
    ])
    text = site.read_text(encoding="utf-8")
    original = text
    if marker in text:
        if snippet not in text:
            raise ValueError("Existing desktop channel configuration differs; refusing to replace it")
    else:
        anchor = "    location = /desktop-updates/latest.json"
        if text.count(anchor) != 1:
            raise ValueError("Existing legacy download location is not unique")
        text = text.replace(anchor, snippet + anchor, 1)
    if legacy is not None:
        prefix = urlsplit(config["canonicalOrigin"]).path.rstrip("/")
        directory = str(Path(config["legacyManifest"]).parent)
        pattern = r"(?m)^\s*location = " + re.escape(prefix) + r"/(doon-workbench-[^/\s]+\.(exe|zip)) \{[^\n]*\}$"
        text = re.sub(pattern, lambda m: "    location = " + prefix + "/" + m.group(1) + " { return 307 " + prefix + ("/DoonWorkbench.exe" if m.group(2) == "exe" else "/DoonWorkbench-portable.zip") + "; }", text)
        anchor = "    location ^~ " + prefix + "/"
        if text.count(anchor) != 1:
            raise ValueError("Original update channel boundary is not unique")
        locations = {prefix + "/" + legacy["file"]: directory + "/" + legacy["file"], prefix + "/DoonWorkbench.exe": directory + "/DoonWorkbench.exe", prefix + "/DoonWorkbench-portable.zip": directory + "/DoonWorkbench-portable.zip"}
        locations[prefix + "/" + legacy["portable"]["file"]] = directory + "/" + legacy["portable"]["file"]
        for url, target in locations.items():
            line = "    location = " + url + " { alias " + target + "; default_type application/octet-stream; add_header Cache-Control \"no-store\" always; }"
            existing = r"(?m)^\s*location = " + re.escape(url) + r" \{[^\n]*\}$"
            if re.search(existing, text):
                text = re.sub(existing, lambda m: line, text)
            else:
                text = text.replace(anchor, line + "\n" + anchor, 1)
    if text == original:
        return False
    atomic(site, text.encode("utf-8"), site.stat().st_mode & 0o777)
    try:
        subprocess.run(["nginx", "-t"], check=True, capture_output=True)
    except Exception:
        atomic(site, original.encode("utf-8"), site.stat().st_mode & 0o777)
        raise
    return True


def check_portable(stage, manifest):
    info = manifest["portable"]
    if info.get("format") != "doon-ready-portable-v1" or info.get("version") != manifest["version"] or info.get("exe_sha256") != manifest["sha256"]:
        raise ValueError("Invalid initialized portable descriptor")
    if not re.fullmatch(r"[a-f0-9]{64}", info["sha256"]) or info["file"] != "doon-workbench-" + manifest["version"] + "-ready-" + info["sha256"] + ".zip":
        raise ValueError("Invalid initialized portable filename")
    archive = stage / "portable.zip"
    if archive.stat().st_size != info["bytes"] or digest(archive) != info["sha256"]:
        raise ValueError("Uploaded portable package does not match its descriptor")
    spec = importlib.util.spec_from_file_location("portable_data", stage / "portable-data.py")
    validator = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(validator)
    validator.verify(archive, manifest["sha256"])
    return archive


def prepare_legacy(config, manifest, package, portable):
    if not config.get("promoteLegacy"):
        return None
    canonical = urlsplit(config["canonicalOrigin"])
    origin = validate(config)
    if canonical.scheme != "https" or canonical.netloc != origin.netloc or canonical.path != "/desktop-updates/" or canonical.query or canonical.fragment:
        raise ValueError("Invalid original update channel")
    path = Path(config["legacyManifest"])
    if path.name != "desktop-latest.json" or not str(path.parent).startswith("/var/www/") or path.parent.is_symlink():
        raise ValueError("Original update directory is invalid")
    previous = json.loads(path.read_bytes())
    if previous["format"] != "doon-workbench-update-v1" or tuple(map(int, previous["version"].split("."))) > tuple(map(int, manifest["version"].split("."))):
        raise ValueError("Original channel cannot be downgraded")
    legacy = dict(manifest)
    legacy["format"] = "doon-workbench-update-v1"
    legacy["file"] = "doon-workbench-" + manifest["version"] + "-windows-x64.exe"
    legacy["notes"] = "更新销售订单模板、业务员识别、双账套下载及一键更新；保留本地资料。"
    target = path.parent / legacy["file"]
    if target.exists():
        if digest(target) != manifest["sha256"]:
            raise ValueError("Original channel version already exists with different bytes")
    else:
        with package.open("rb") as source, target.open("xb") as output:
            shutil.copyfileobj(source, output)
        target.chmod(0o644)
    archive = path.parent / manifest["portable"]["file"]
    if archive.exists():
        if digest(archive) != manifest["portable"]["sha256"]:
            raise ValueError("Immutable initialized portable package differs")
    else:
        with portable.open("rb") as source, archive.open("xb") as output:
            shutil.copyfileobj(source, output)
            output.flush()
            os.fsync(output.fileno())
        archive.chmod(0o644)
    return legacy


def pointer(directory, name, target):
    link = directory / ("release-link-" + str(time.time_ns()))
    os.symlink(target, link)
    os.replace(link, directory / name)


def get(url):
    with urllib.request.urlopen(url, timeout=30) as response:
        if response.status != 200:
            raise ValueError("Unexpected HTTP status")
        return response.read()


def prune_releases(stage, config, version):
    """Run under the publish lock, after both enabled channels verify over HTTPS."""
    if stage.parent != STAGING_ROOT or not STAGE_NAME.fullmatch(stage.name) or stage.is_symlink():
        raise ValueError("Invalid desktop release staging directory")
    current = tuple(map(int, version.split(".")))
    directories = [Path(config["releaseDirectory"])]
    if config.get("promoteLegacy"):
        directories.append(Path(config["legacyManifest"]).parent)
    for directory in directories:
        if directory.is_symlink() or not directory.is_dir():
            raise ValueError("Invalid desktop release directory: " + str(directory))

    old_files = []
    for directory in directories:
        for entry in directory.iterdir():
            match = RELEASE_FILE.fullmatch(entry.name)
            if match and tuple(map(int, match[1].split("."))) < current and not entry.is_symlink() and entry.is_file():
                old_files.append(entry)
    for entry in old_files:
        entry.unlink()

    old_stages = 0
    for candidate in STAGING_ROOT.iterdir():
        if candidate == stage or not STAGE_NAME.fullmatch(candidate.name) or candidate.is_symlink() or not candidate.is_dir():
            continue
        try:
            previous = json.loads((candidate / "latest.json").read_bytes())
            previous_config = json.loads((candidate / "context.json").read_bytes())["config"]
            old_version = previous["version"]
            same_channel = all(previous_config[key] == config[key] for key in ("releaseDirectory", "legacyManifest"))
        except (FileNotFoundError, ValueError, KeyError, TypeError):
            continue
        if same_channel and isinstance(old_version, str) and re.fullmatch(r"\d+\.\d+\.\d+", old_version) and tuple(map(int, old_version.split("."))) < current:
            shutil.rmtree(candidate)
            old_stages += 1
    shutil.rmtree(stage)
    return {"oldFilesRemoved": len(old_files), "oldStagesRemoved": old_stages}


def publish_locked(stage):
    context = json.loads((stage / "context.json").read_text(encoding="utf-8"))
    config = context["config"]
    origin = validate(config)
    manifest_bytes = (stage / "latest.json").read_bytes()
    manifest = json.loads(manifest_bytes)
    version = manifest["version"]
    if manifest["format"] != "doon-kingdee-workbench-update-v1" or not re.fullmatch(r"\d+\.\d+\.\d+", version) or manifest["file"] != f"DoonWorkbench-{version}.exe":
        raise ValueError("Invalid desktop release manifest")
    package = stage / "new.exe"
    if package.stat().st_size != manifest["bytes"] or digest(package) != manifest["sha256"]:
        raise ValueError("Uploaded program does not match manifest")
    portable = check_portable(stage, manifest)
    directory = Path(config["releaseDirectory"])
    directory.mkdir(mode=0o755, parents=True, exist_ok=True)
    if directory.is_symlink():
        raise ValueError("Release directory cannot be a symlink")
    target = directory / manifest["file"]
    if target.exists():
        if digest(target) != manifest["sha256"]:
            raise ValueError("An immutable release already exists with different bytes")
    else:
        with package.open("rb") as source, target.open("xb") as output:
            shutil.copyfileobj(source, output)
            output.flush()
            os.fsync(output.fileno())
        target.chmod(0o644)
    latest = directory / "latest.json"
    previous = latest.read_bytes() if latest.exists() else None
    if previous is not None:
        old = json.loads(previous)
        if tuple(map(int, old["version"].split("."))) > tuple(map(int, version.split("."))):
            raise ValueError("Refusing to downgrade a newer published release")
    site = Path(config["nginxSite"])
    changed = False
    installed_config_hash = None
    pointer_changed = False
    legacy_changed = False
    legacy_pointer_changed = False
    if config.get("promoteLegacy") and digest(Path(config["legacyManifest"])) != context["legacyHash"]:
        raise ValueError("Original update pointer changed after preflight; retry without replacing it")
    if config.get("promoteLegacy") and os.readlink(Path(config["legacyManifest"]).parent / "DoonWorkbench-portable.zip") != context["previousPortable"]:
        raise ValueError("Portable download pointer changed after preflight")
    legacy = prepare_legacy(config, manifest, package, portable)
    try:
        if site.read_bytes() != (stage / "nginx.before").read_bytes():
            raise ValueError("Nginx configuration changed after preflight; retry without replacing it")
        changed = configure(site, config, legacy)
        installed_config_hash = digest(site)
        link = directory / ("download-link-" + str(time.time_ns()))
        os.symlink(manifest["file"], link)
        os.replace(link, directory / "DoonWorkbench.exe")
        atomic(latest, manifest_bytes)
        pointer_changed = True
        if legacy is not None:
            if digest(Path(config["legacyManifest"])) != context["legacyHash"]:
                raise ValueError("Original update pointer changed during publication; retained it")
            legacy_directory = Path(config["legacyManifest"]).parent
            legacy_pointer_changed = True
            pointer(legacy_directory, "DoonWorkbench.exe", legacy["file"])
            pointer(legacy_directory, "DoonWorkbench-portable.zip", manifest["portable"]["file"])
            atomic(Path(config["legacyManifest"]), json.dumps(legacy, ensure_ascii=False, indent=2).encode("utf-8"))
            legacy_changed = True
        if changed:
            subprocess.run(["systemctl", "reload", "nginx"], check=True, capture_output=True)
        health = f"https://{origin.netloc}/health"
        for attempt in range(10):
            try:
                current = json.loads(get(config["origin"] + "latest.json"))
                if current != manifest or hashlib.sha256(get(config["origin"] + manifest["file"])).hexdigest() != manifest["sha256"]:
                    raise ValueError("Published HTTPS bytes do not match release")
                get(health)
                if legacy is not None:
                    if json.loads(get(config["canonicalOrigin"] + "latest.json")) != legacy or hashlib.sha256(get(config["canonicalOrigin"] + legacy["file"])).hexdigest() != manifest["sha256"]:
                        raise ValueError("Original update channel did not switch to the new version")
                    if hashlib.sha256(get(config["canonicalOrigin"] + "DoonWorkbench-portable.zip")).hexdigest() != manifest["portable"]["sha256"]:
                        raise ValueError("Initialized portable download did not switch to the verified package")
                break
            except Exception:
                if attempt == 9:
                    raise
                time.sleep(1)
        if legacy is None and digest(Path(config["legacyManifest"])) != context["legacyHash"]:
            raise ValueError("Legacy complete-workbench release pointer changed")
        return manifest
    except Exception:
        if legacy_changed or legacy_pointer_changed:
            original_legacy = (stage / "legacy.before").read_bytes()
            current_legacy = Path(config["legacyManifest"]).read_bytes()
            if current_legacy != original_legacy and json.loads(current_legacy) != legacy:
                raise RuntimeError("Another publisher changed the original update pointer; retained it")
            atomic(Path(config["legacyManifest"]), original_legacy)
            pointer(Path(config["legacyManifest"]).parent, "DoonWorkbench.exe", json.loads(original_legacy)["file"])
            pointer(Path(config["legacyManifest"]).parent, "DoonWorkbench-portable.zip", context["previousPortable"])
        if pointer_changed and previous is not None:
            atomic(latest, previous)
            old = json.loads(previous)
            link = directory / ("rollback-link-" + str(time.time_ns()))
            os.symlink(old["file"], link)
            os.replace(link, directory / "DoonWorkbench.exe")
        if changed:
            if digest(site) != installed_config_hash:
                raise RuntimeError("Another deployment changed Nginx configuration; retained it for manual review")
            atomic(site, (stage / "nginx.before").read_bytes(), site.stat().st_mode & 0o777)
            subprocess.run(["nginx", "-t"], check=True, capture_output=True)
            subprocess.run(["systemctl", "reload", "nginx"], check=True, capture_output=True)
        raise


def publish(stage):
    context = json.loads((stage / "context.json").read_text(encoding="utf-8"))
    config = context["config"]
    validate(config)
    directory = Path(config["releaseDirectory"])
    directory.mkdir(mode=0o755, parents=True, exist_ok=True)
    if directory.is_symlink():
        raise ValueError("Release directory cannot be a symlink")
    with (directory / ".publish.lock").open("a+b") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        manifest = publish_locked(stage)
        # Rollback is finished before any older binaries are removed.
        cleanup = prune_releases(stage, config, manifest["version"])
        print(json.dumps({"published": True, "version": manifest["version"], "sha256": manifest["sha256"], "download": config.get("canonicalOrigin", config["origin"]) + "DoonWorkbench.exe", "originalEntryUpdated": bool(config.get("promoteLegacy")), "applicationRestarted": False, **cleanup}))


if __name__ == "__main__":
    action = sys.argv[1]
    if action == "setup":
        import base64
        setup(json.loads(base64.b64decode(sys.argv[2])), Path(sys.argv[3]))
    elif action == "publish":
        publish(Path(sys.argv[2]))
    else:
        raise ValueError("Unsupported publish action")
