"""Assemble the portable Windows 11 x64 package with Windows binaries."""

import argparse
from hashlib import file_digest
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
PYTHON = (
    "https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip",
    "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964",
)
WEBVIEW = (
    "https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/"
    "fb04cb1e-4719-4b6d-adbd-c0733f160944/"
    "Microsoft.WebView2.FixedVersionRuntime.158.0.4370.61.x64.cab",
    "46f5d06fa2d0709513f0e92df5ece1d95acd22b2748bb17385bd35e8b0514567",
)


def checksum(path):
    with path.open("rb") as file:
        return file_digest(file, "sha256").hexdigest()


def archive(path, source):
    url, digest = source
    if path.is_file() and checksum(path) == digest:
        return path

    print(f"Downloading {url.rsplit('/', 1)[-1]}", flush=True)
    with TemporaryDirectory(dir=path.parent) as download:
        part = Path(download) / path.name
        with urlopen(url, timeout=60) as response, part.open("wb") as out:
            shutil.copyfileobj(response, out, length=1024 * 1024)
        if checksum(part) != digest:
            raise ValueError(f"Checksum mismatch for {path.name}")
        part.replace(path)
    return path


def run(*args, env=None):
    subprocess.run(args, cwd=ROOT, env=env, check=True)


def build_launcher(folder, staging, dotnet):
    source = staging / "launcher"
    source.mkdir()
    for name in ("AntennaLab.csproj", "AppIcon.ico", "Program.cs"):
        shutil.copy2(ROOT / "desktop" / "windows" / name, source)
    env = {
        **os.environ,
        "DOTNET_CLI_HOME": str(staging / "dotnet"),
        "DOTNET_CLI_TELEMETRY_OPTOUT": "1",
        "DOTNET_NOLOGO": "1",
    }
    out = staging / "launcher-out"
    run(dotnet, "publish", str(source / "AntennaLab.csproj"), "-c", "Release", "-o", str(out), env=env)
    if not (out / "AntennaLab.exe").is_file() or not any(out.rglob("WebView2Loader.dll")):
        raise FileNotFoundError("The Windows launcher or the WebView2 loader is missing from the publish output.")
    shutil.copytree(out, folder, dirs_exist_ok=True)


def build_bundle(folder, staging, cache, uv, dotnet):
    python_zip = archive(cache / PYTHON[0].rsplit("/", 1)[-1], PYTHON)
    webview_cab = archive(cache / "webview2-x64.cab", WEBVIEW)

    python = folder / "Python"
    with ZipFile(python_zip) as source:
        source.extractall(python)
    (python / "python314._pth").write_text(
        "python314.zip\n.\n..\\App\nLib\\site-packages\nimport site\n",
        encoding="utf-8",
    )
    run(
        uv, "pip", "install", "--python-version", "3.14",
        "--python-platform", "x86_64-pc-windows-msvc", "--no-compile-bytecode",
        "--cache-dir", str(cache / "uv"), "--target", str(python / "Lib" / "site-packages"),
        "-r", "requirements-api.txt",
    )

    app = folder / "App"
    for relative in ("api", "engine", "frontend/dist"):
        shutil.copytree(ROOT / relative, app / relative, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
    (app / "desktop").mkdir()
    shutil.copy2(ROOT / "desktop" / "antennalab.py", app / "desktop")
    for relative in ("report.py", "export.py", "LICENSE"):
        shutil.copy2(ROOT / relative, app)

    extracted = staging / "webview"
    extracted.mkdir()
    if os.name == "nt":
        run("expand.exe", str(webview_cab), "-F:*", str(extracted))
    else:
        run("bsdtar", "-xf", str(webview_cab), "-C", str(extracted))
    browser = next(extracted.rglob("msedgewebview2.exe"), None)
    if browser is None:
        raise FileNotFoundError("The Microsoft cabinet did not contain msedgewebview2.exe.")
    shutil.move(browser.parent, app / "WebView2")

    build_launcher(folder, staging, dotnet)
    (folder / "START HERE.txt").write_text(
        "AntennaLab for Windows 11 x64\n\n"
        "Extract the whole AntennaLab folder to a local drive and open AntennaLab.exe.\n"
        "Calculations, Touchstone files, measurement projects and file exports work offline.\n"
        "If the WebView2 window cannot open, AntennaLab opens in your browser. Keep its status window open to continue.\n"
        "Choose TR or EN in the header to change the interface language.\n"
        "Reference links open in your system browser.\n\n"
        "AntennaLab klasörünün tamamını çıkarın ve AntennaLab.exe dosyasını açın.\n"
        "Tarayıcıda açılırsa kullanım sırasında AntennaLab durum penceresini açık tutun.\n"
        "Arayüz dilini değiştirmek için üst çubuktaki TR veya EN düğmesine tıklayın.\n",
        encoding="utf-8",
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--uv", default="uv")
    parser.add_argument("--dotnet", default="dotnet")
    parser.add_argument("--cache", type=Path, default=ROOT / "build" / "windows-downloads")
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / "desktop" / "AntennaLab-Windows-x64.zip")
    options = parser.parse_args()
    cache, output = options.cache.resolve(), options.output.resolve()
    cache.mkdir(parents=True, exist_ok=True)
    output.parent.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "VITE_API_URL": ""}
    npm = ("cmd.exe", "/d", "/c", "npm.cmd") if os.name == "nt" else ("npm",)
    run(*npm, "--prefix", "frontend", "ci")
    run(*npm, "--prefix", "frontend", "run", "build", env=env)

    with TemporaryDirectory(prefix="antennalab-windows-") as temporary:
        staging = Path(temporary)
        folder = staging / "AntennaLab"
        build_bundle(folder, staging, cache, options.uv, options.dotnet)
        with TemporaryDirectory(dir=output.parent) as destination:
            partial = Path(destination) / output.name
            with ZipFile(partial, "w", compression=ZIP_DEFLATED, compresslevel=1) as package:
                for file in sorted(folder.rglob("*")):
                    if file.is_file():
                        package.write(file, file.relative_to(staging))
            partial.replace(output)
    print(output)


if __name__ == "__main__":
    main()
