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
    (stage / "context.json").write_text(json.dumps({"config": config, "legacyHash": legacy_hash}), encoding="utf-8")
    print(json.dumps({"stage": str(stage), "legacyHash": legacy_hash, "ready": True}))


def configure(site, config):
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
    if marker in text:
        if snippet not in text:
            raise ValueError("Existing desktop channel configuration differs; refusing to replace it")
        return False
    anchor = "    location = /desktop-updates/latest.json"
    if text.count(anchor) != 1:
        raise ValueError("Existing legacy download location is not unique")
    atomic(site, text.replace(anchor, snippet + anchor, 1).encode("utf-8"), site.stat().st_mode & 0o777)
    try:
        subprocess.run(["nginx", "-t"], check=True, capture_output=True)
    except Exception:
        atomic(site, text.encode("utf-8"), site.stat().st_mode & 0o777)
        raise
    return True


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
    try:
        if site.read_bytes() != (stage / "nginx.before").read_bytes():
            raise ValueError("Nginx configuration changed after preflight; retry without replacing it")
        changed = configure(site, config)
        installed_config_hash = digest(site)
        link = directory / ("download-link-" + str(time.time_ns()))
        os.symlink(manifest["file"], link)
        os.replace(link, directory / "DoonWorkbench.exe")
        atomic(latest, manifest_bytes)
        pointer_changed = True
        if changed:
            subprocess.run(["systemctl", "reload", "nginx"], check=True, capture_output=True)
        health = f"https://{origin.netloc}/health"
        for attempt in range(10):
            try:
                current = json.loads(get(config["origin"] + "latest.json"))
                if current != manifest or hashlib.sha256(get(config["origin"] + manifest["file"])).hexdigest() != manifest["sha256"]:
                    raise ValueError("Published HTTPS bytes do not match release")
                get(health)
                break
            except Exception:
                if attempt == 9:
                    raise
                time.sleep(1)
        if digest(Path(config["legacyManifest"])) != context["legacyHash"]:
            raise ValueError("Legacy complete-workbench release pointer changed")
        print(json.dumps({"published": True, "version": version, "sha256": manifest["sha256"], "download": config["origin"] + "DoonWorkbench.exe", "legacyUnchanged": True, "applicationRestarted": False}))
    except Exception:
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
