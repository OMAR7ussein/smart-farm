"""3D maquette simulator — run on the laptop (from the pi/ folder):

    python simulator-3d/run.py config.sim.yaml [--port 8090] [--speed 10]

Starts the same Pi program as simulator.py (same logic, same MQTT contract, same device ID / secret, so the
website sees a real Pi) with simulated hardware, and serves the live 3D view on http://localhost:8090.
The page talks to this process over a WebSocket (/ws); it is reachable from this laptop only.
Build the page once first:  cd simulator-3d && npm install && npm run build
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import mimetypes
import sys
import threading
from http import HTTPStatus
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))  # the pi/ folder: smartfarm package

from websockets.asyncio.server import serve  # noqa: E402
from websockets.datastructures import Headers  # noqa: E402
from websockets.http11 import Response  # noqa: E402

from bridge import Bridge, CommandError  # noqa: E402
from smartfarm.app import App  # noqa: E402
from smartfarm.config import load  # noqa: E402
from smartfarm.hardware.sim import SimHardware  # noqa: E402

log = logging.getLogger("sim3d")
DIST = HERE / "dist"
STATE_EVERY_S = 0.1  # 10 updates per second
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")


def static_response(path: str) -> Response:
    rel = path.split("?", 1)[0].lstrip("/") or "index.html"
    f = (DIST / rel).resolve()
    if DIST not in f.parents or not f.is_file():  # nothing outside dist/
        f = DIST / "index.html" if "." not in rel.rsplit("/", 1)[-1] else None
    if f is None or not f.is_file():
        return Response(HTTPStatus.NOT_FOUND, "Not Found", Headers({"Content-Type": "text/plain"}), b"Not found")
    body = f.read_bytes()
    ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
    headers = Headers({"Content-Type": ctype, "Content-Length": str(len(body)), "Cache-Control": "no-cache",
                       "X-Content-Type-Options": "nosniff"})
    return Response(HTTPStatus.OK, "OK", headers, body)


def start_web(bridge: Bridge, port: int) -> None:
    async def process_request(connection, request):
        if request.path != "/ws":
            return static_response(request.path)
        return None  # WebSocket handshake

    async def handler(ws):
        async def push():
            while True:
                await ws.send(json.dumps(bridge.state()))
                await asyncio.sleep(STATE_EVERY_S)

        sender = asyncio.create_task(push())
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                    await asyncio.to_thread(bridge.command, msg)  # network up/down may block a moment
                except (json.JSONDecodeError, CommandError) as e:
                    code = str(e) if isinstance(e, CommandError) else "bad_json"
                    await ws.send(json.dumps({"type": "error", "code": code}))
        finally:
            sender.cancel()

    async def main():
        # Only this page may open the control socket (another website in the browser cannot).
        origins = [f"http://localhost:{port}", f"http://127.0.0.1:{port}", "http://localhost:5174"]
        async with serve(handler, "127.0.0.1", port, process_request=process_request, origins=origins,
                         max_size=4096):
            await asyncio.Future()

    threading.Thread(target=lambda: asyncio.run(main()), name="sim3d-web", daemon=True).start()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="3D maquette simulator")
    ap.add_argument("config", nargs="?", default="config.yaml")
    ap.add_argument("--port", type=int, default=8090)
    ap.add_argument("--speed", type=float, choices=[1, 10, 60], help="time speed for drying, soak, tank and flow")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    if not (DIST / "index.html").is_file():
        print("The 3D page is not built yet. Build it once:\n\n"
              f"    cd \"{HERE}\"\n    npm install\n    npm run build\n\nthen run this command again.", file=sys.stderr)
        sys.exit(1)

    cfg = load(a.config)
    if a.speed:
        cfg["simulator"]["speed"] = a.speed
    cfg["storage"]["db_file"] = cfg["storage"]["db_file"].replace(".db", "_sim.db")  # same as simulator.py
    hw = SimHardware(cfg)
    hw.auto_refill = False  # the tank is filled / emptied from the controls panel
    app = App(cfg, hw, simulated=True)
    start_web(Bridge(app, hw), a.port)
    log.info("3D view: http://localhost:%d", a.port)
    app.run()  # main thread (Ctrl+C stops it cleanly: valves and pump off)
