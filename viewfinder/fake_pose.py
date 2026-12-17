#!/usr/bin/env python3
"""Stand-in for the viewfinder's plate solver: streams a slowly drifting pointing over WebSocket.

The real solver (camera + plate solving + IMU) sends exactly these messages, so the HUD can be
developed and tested without hardware.

    pip install websockets
    python3 fake_pose.py --ra 83.8 --dec -1.2 --lat 51.5 --lon -0.12
    open "http://localhost:8765/?hud=1&ws=ws://localhost:8899"

Message format (JSON, one per frame, 20-100 per second on the real device):
    {"ra": deg, "dec": deg, "roll": deg,        # J2000 centre of the display; roll = position
                                                #   angle of display-up, from north through east
     "lat": deg, "lon": deg,                    # optional, from GPS
     "time": "2026-12-17T22:15:00Z"}            # optional, from GPS (the Pi has no clock battery)
"""
import argparse
import asyncio
import json
import math
import time
from datetime import datetime, timezone

import websockets


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ra", type=float, default=83.8)
    ap.add_argument("--dec", type=float, default=-1.2)
    ap.add_argument("--roll", type=float, default=0.0)
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--time", help="ISO time to report instead of the clock, e.g. 2026-12-17T22:00:00Z")
    ap.add_argument("--wobble", type=float, default=1.5, help="hand-shake style wander, degrees")
    ap.add_argument("--port", type=int, default=8899)
    ap.add_argument("--hz", type=float, default=30)
    a = ap.parse_args()
    t0 = time.time()
    fixed = datetime.fromisoformat(a.time.replace("Z", "+00:00")) if a.time else None

    async def handler(ws):
        while True:
            t = time.time() - t0
            msg = {
                "ra": a.ra + a.wobble * math.sin(t * 0.37) + 0.8 * math.sin(t * 0.11),
                "dec": a.dec + a.wobble * math.sin(t * 0.29 + 1.0),
                "roll": a.roll + 5 * math.sin(t * 0.13),
            }
            if a.lat is not None and a.lon is not None:
                msg.update(lat=a.lat, lon=a.lon)
            now = (fixed.timestamp() + t) if fixed else time.time()
            msg["time"] = datetime.fromtimestamp(now, timezone.utc).isoformat().replace("+00:00", "Z")
            await ws.send(json.dumps(msg))
            await asyncio.sleep(1 / a.hz)

    async with websockets.serve(handler, "0.0.0.0", a.port):
        print(f"pose feed on ws://localhost:{a.port}  (Ctrl-C to stop)")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
