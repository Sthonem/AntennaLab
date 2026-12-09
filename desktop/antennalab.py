"""Run AntennaLab in a native window backed by a local-only API."""

import argparse
from contextlib import contextmanager
import errno
from pathlib import Path
import socket
import sys
from threading import Thread
import time


@contextmanager
def local_server():
    import uvicorn

    from api.main import create_app

    with socket.socket() as listener:
        # Keep the browser origin stable for theme preferences when possible.
        option = socket.SO_EXCLUSIVEADDRUSE if sys.platform == "win32" else socket.SO_REUSEADDR
        listener.setsockopt(socket.SOL_SOCKET, option, 1)
        try:
            listener.bind(("127.0.0.1", 8766))
        except OSError as error:
            if error.errno != errno.EADDRINUSE and getattr(error, "winerror", None) not in (10013, 10048):
                raise
            listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]

        server = uvicorn.Server(uvicorn.Config(
            create_app(desktop=True), host="127.0.0.1", port=port,
            http="h11", loop="asyncio", ws="none", lifespan="on",
            access_log=False, proxy_headers=False, server_header=False, log_config=None,
        ))
        worker = Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        worker.start()

        try:
            deadline = time.monotonic() + 10
            while worker.is_alive() and not server.started and time.monotonic() < deadline:
                time.sleep(0.025)
            if not server.started:
                raise RuntimeError("The local AntennaLab server could not start.")
            yield f"http://127.0.0.1:{port}"
        finally:
            server.should_exit = True
            worker.join(timeout=5)


def open_window(url):
    import webview

    renderer = None
    if sys.platform == "win32":
        runtime = Path(__file__).resolve().parents[1] / "WebView2"
        if not (runtime / "msedgewebview2.exe").is_file():
            raise RuntimeError("Extract the entire AntennaLab folder before opening the application.")
        webview.settings["WEBVIEW2_RUNTIME_PATH"] = str(runtime)
        renderer = "edgechromium"

    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.settings["ALLOW_FILE_URLS"] = False
    webview.create_window("AntennaLab", url, width=1280, height=880, min_size=(680, 500))
    webview.start(gui=renderer, private_mode=False)


def show_error(error):
    title = "AntennaLab could not start"
    if sys.platform == "win32":
        from ctypes import windll

        windll.user32.MessageBoxW(None, str(error), title, 0x10)
    else:
        from AppKit import NSAlert, NSApplication

        NSApplication.sharedApplication()
        alert = NSAlert.alloc().init()
        alert.setMessageText_(title)
        alert.setInformativeText_(str(error))
        alert.runModal()


def main():
    parser = argparse.ArgumentParser(description="AntennaLab desktop application")
    parser.add_argument("--serve", action="store_true", help="serve the desktop build without a window")
    parser.add_argument("--ready-file", type=Path, help="write the local URL to a file in serve mode")
    options = parser.parse_args()

    try:
        with local_server() as url:
            if options.serve:
                if options.ready_file:
                    options.ready_file.write_text(url + "\n", encoding="utf-8")
                else:
                    print(url, flush=True)
                while True:
                    time.sleep(1)
            open_window(url)
    except KeyboardInterrupt:
        pass
    except Exception as error:
        if options.serve:
            raise
        show_error(error)
        raise SystemExit(1) from error


if __name__ == "__main__":
    main()
