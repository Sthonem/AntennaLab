"""Check that an extracted desktop package starts and serves its offline UI."""

import argparse
import json
from pathlib import Path
from subprocess import Popen, TimeoutExpired
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def wait_for_address(process, ready_file):
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"The desktop process exited with code {process.returncode}.")
        if ready_file.is_file():
            address = ready_file.read_text(encoding="utf-8").strip()
            if address:
                parsed = urlsplit(address)
                if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or not parsed.port:
                    raise RuntimeError("The desktop app did not report a loopback address.")
                return address
        time.sleep(0.1)
    raise RuntimeError("The desktop did not become ready within 20 seconds.")


def check_app(address):
    with urlopen(address, timeout=5) as response:
        if b'id="root"' not in response.read() or not response.headers.get("Content-Security-Policy"):
            raise RuntimeError("The desktop frontend or its content policy is missing.")
    calculation = Request(
        f"{address}/calculate/wavelength",
        data=json.dumps({"frequency": 2.4e9}).encode(),
        headers={"Content-Type": "application/json", "Origin": address},
    )
    with urlopen(calculation, timeout=5) as response:
        result = json.load(response)
        wavelength = next(item["value"] for item in result["results"] if item["key"] == "wavelength")
        if not 124 < wavelength < 126:
            raise RuntimeError("The bundled calculation returned an unexpected result.")
    with urlopen(f"{address}/api/measurements/example", timeout=5) as response:
        if len(json.load(response)["frequency_mhz"]) != 11:
            raise RuntimeError("The bundled measurement example is incomplete.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", nargs="+", help="packaged app or Python executable and entry script")
    options = parser.parse_args()
    with TemporaryDirectory() as directory:
        ready_file = Path(directory) / "ready.txt"
        with Popen([*options.command, "--serve", "--ready-file", str(ready_file)]) as process:
            try:
                check_app(wait_for_address(process, ready_file))
            finally:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except TimeoutExpired:
                    process.kill()
    print("Bundled offline frontend, calculator and measurement example passed.")


if __name__ == "__main__":
    main()
