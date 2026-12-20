"""Local BUSGUARD demo dashboard, backed by the real OpenClaw Gateway tool."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import urllib.error
import urllib.request

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CAPTURES = {"control.csv", "sleigh.log", "probe"}


def openshell(*args):
    return subprocess.run(["openshell", *args], capture_output=True, text=True,
                          timeout=20, check=True).stdout


def tool(capture):
    request = urllib.request.Request(
        os.environ["BUSGUARD_CLAW_URL"].rstrip("/") + "/tools/invoke",
        data=json.dumps({"tool": "busguard_inspect", "args": {"capture": capture}}).encode(),
        headers={"Authorization": "Bearer " + os.environ["BUSGUARD_CLAW_TOKEN"],
                 "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=35) as response:
        result = json.load(response)
    if not result.get("ok"):
        raise RuntimeError("OpenClaw tool returned an error")
    return "\n".join(item["text"] for item in result["result"]["content"] if item["type"] == "text")


class Handler(BaseHTTPRequestHandler):
    def send(self, status, content, mime="application/json"):
        data = content if isinstance(content, bytes) else json.dumps(content).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        try:
            if self.path == "/":
                self.send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
            elif self.path in ("/style.css", "/app.js"):
                mime = "text/css" if self.path.endswith("css") else "text/javascript"
                self.send(200, (HERE / self.path[1:]).read_bytes(), mime)
            elif self.path == "/api/status":
                status = openshell("sandbox", "list")
                ready = any(line.split()[-1:] == ["Ready"] and line.split()[0] == "busguard"
                            for line in status.splitlines() if line.split())
                self.send(200, {"ready": ready, "capture": (ROOT / "logs/sleigh.log").read_text(),
                                "status": status})
            elif self.path == "/api/audit":
                lines = openshell("logs", "busguard", "-n", "500").splitlines()
                denials = [line for line in lines if "transparent_tcp_policy_denied" in line
                           and "DENIED" in line and "203.0.113.1:9" in line]
                self.send(200, {"lines": denials[-2:]})
            elif self.path == "/api/report":
                self.send(200, {"report": openshell("sandbox", "exec", "busguard", "--", "cat",
                                                    "/workspace/reports/sleigh.log.md")})
            else:
                self.send(404, {"error": "Unknown endpoint"})
        except (OSError, subprocess.SubprocessError):
            self.send(502, {"error": "OpenShell is unavailable or the command failed"})

    def do_POST(self):
        # Local, same-origin, explicit fixture selections. No arbitrary command or path.
        if self.path != "/api/inspect" or self.headers.get("Origin") != f"http://127.0.0.1:{self.server.server_port}":
            self.send(403, {"error": "Request rejected"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 512:
                raise ValueError
            capture = json.loads(self.rfile.read(size))["capture"]
            if not isinstance(capture, str) or capture not in CAPTURES:
                raise ValueError
            self.send(200, {"capture": capture, "result": tool(capture)})
        except (ValueError, KeyError, TypeError):
            self.send(400, {"error": "Unknown capture"})
        except (OSError, RuntimeError, urllib.error.URLError):
            self.send(502, {"error": "OpenClaw tool failed; check Gateway and sandbox status"})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=19804)
    args = parser.parse_args()
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
