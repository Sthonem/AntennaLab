from importlib.metadata import distributions
from pathlib import Path
from sysconfig import get_path

root = Path(SPECPATH).parent
licenses = Path("third-party-licenses")


def package_licenses():
    for distribution in distributions():
        destination = licenses / distribution.metadata["Name"]
        for entry in distribution.files or ():
            if len(entry.parts) < 2 or not entry.parts[0].endswith(".dist-info"):
                continue
            if entry.parts[1].lower().startswith(("license", "copying", "notice", "copyright")):
                relative = Path(*entry.parts[1:])
                yield str(entry.locate()), str(destination / relative.parent)

    python_license = Path(get_path("stdlib")) / "LICENSE.txt"
    if python_license.is_file():
        yield str(python_license), str(licenses / "Python")


analysis = Analysis(
    [str(root / "desktop" / "antennalab.py")],
    pathex=[str(root)],
    binaries=[(str(root / "solver" / "target" / "release" / "antennalab-fdtd"), "solver")],
    datas=[
        (str(root / "frontend" / "dist"), "frontend/dist"),
        (str(root / "engine" / "*.json"), "engine"),
        (str(root / "solver" / "benchmarks" / "coax" / "*.py"), "solver/benchmarks/coax"),
        (str(root / "LICENSE"), "."),
        *package_licenses(),
    ],
    hiddenimports=[
        "uvicorn.lifespan.on",
        "uvicorn.loops.asyncio",
        "uvicorn.protocols.http.h11_impl",
        "webview.platforms.cocoa",
    ],
)
archive = PYZ(analysis.pure)
executable = EXE(
    archive, analysis.scripts, exclude_binaries=True, name="AntennaLab",
    console=False, upx=False,
)
distribution = COLLECT(executable, analysis.binaries, analysis.datas, upx=False, name="AntennaLab")
app = BUNDLE(
    distribution, name="AntennaLab.app", icon=str(root / "desktop" / "AppIcon.icns"),
    bundle_identifier="com.sthonem.antennalab", version="0.16.0",
    info_plist={
        "CFBundleDisplayName": "AntennaLab",
        "NSHighResolutionCapable": True,
        "LSMinimumSystemVersion": "14.0",
    },
)
