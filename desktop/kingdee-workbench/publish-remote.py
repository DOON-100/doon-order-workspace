"""Publish immutable desktop binaries; never open application data or restart the app."""
import hashlib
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
    (stage / "context.json").write_text(json.dumps({"config": config, "legacyHash": legacy_hash}), encoding="utf-8")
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


def prepare_legacy(config, manifest, package):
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
    archive = path.parent / ("doon-workbench-" + manifest["version"] + "-portable.zip")
    if not archive.exists():
        with zipfile.ZipFile(archive, "x", zipfile.ZIP_DEFLATED) as bundle:
            bundle.write(target, "DoonWorkbench.exe")
            bundle.writestr("使用说明.txt", "把程序放在原 data 文件夹旁使用；以后点击右下角一键更新。安装包不含 data，不覆盖本地资料。")
        archive.chmod(0o644)
    with zipfile.ZipFile(archive) as bundle:
        if sorted(bundle.namelist()) != sorted(["DoonWorkbench.exe", "使用说明.txt"]) or hashlib.sha256(bundle.read("DoonWorkbench.exe")).hexdigest() != manifest["sha256"]:
            raise ValueError("Portable archive does not match the release")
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
    if config.get("promoteLegacy") and digest(Path(config["legacyManifest"])) != context["legacyHash"]:
        raise ValueError("Original update pointer changed after preflight; retry without replacing it")
    legacy = prepare_legacy(config, manifest, package)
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
            pointer(legacy_directory, "DoonWorkbench.exe", legacy["file"])
            pointer(legacy_directory, "DoonWorkbench-portable.zip", "doon-workbench-" + manifest["version"] + "-portable.zip")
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
                break
            except Exception:
                if attempt == 9:
                    raise
                time.sleep(1)
        if legacy is None and digest(Path(config["legacyManifest"])) != context["legacyHash"]:
            raise ValueError("Legacy complete-workbench release pointer changed")
        print(json.dumps({"published": True, "version": version, "sha256": manifest["sha256"], "download": config.get("canonicalOrigin", config["origin"]) + "DoonWorkbench.exe", "originalEntryUpdated": legacy is not None, "applicationRestarted": False}))
    except Exception:
        if legacy_changed:
            original_legacy = (stage / "legacy.before").read_bytes()
            if json.loads(Path(config["legacyManifest"]).read_bytes()) != legacy:
                raise RuntimeError("Another publisher changed the original update pointer; retained it")
            atomic(Path(config["legacyManifest"]), original_legacy)
            pointer(Path(config["legacyManifest"]).parent, "DoonWorkbench.exe", json.loads(original_legacy)["file"])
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
        publish_locked(stage)


if __name__ == "__main__":
    action = sys.argv[1]
    if action == "setup":
        import base64
        setup(json.loads(base64.b64decode(sys.argv[2])), Path(sys.argv[3]))
    elif action == "publish":
        publish(Path(sys.argv[2]))
    else:
        raise ValueError("Unsupported publish action")
