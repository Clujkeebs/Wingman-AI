"""A slow file server with Range support, for the app's resume tests. Logs where each request started."""
import os, re, shutil, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SIZES = {"/small": 20_000, "/big": 6_000_000}
LOG = []

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/quick.gguf" and os.environ.get("WINGLET_QUICK_TEST_FILE"):
            with open(os.environ["WINGLET_QUICK_TEST_FILE"], "rb") as src:
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(os.fstat(src.fileno()).st_size))
                self.end_headers()
                shutil.copyfileobj(src, self.wfile, length=1024 * 1024)
            return
        if path == "/log":
            if "reset" in self.path: LOG.clear()
            body = "\n".join(LOG).encode()
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body); return
        if path not in SIZES:
            self.send_response(404); self.send_header("Content-Length", "0"); self.end_headers(); return
        size, m = SIZES[path], re.match(r"bytes=(\d+)-", self.headers.get("Range", ""))
        start = int(m.group(1)) if m else 0
        LOG.append(f"{path[1:]} {start}")
        self.send_response(206 if m else 200)
        if m: self.send_header("Content-Range", f"bytes {start}-{size - 1}/{size}")
        for k, v in {"Accept-Ranges": "bytes", "ETag": '"fixed"', "Last-Modified": "Wed, 23 Dec 2026 00:00:00 GMT", "Content-Type": "application/octet-stream", "Content-Length": str(size - start)}.items(): self.send_header(k, v)
        self.end_headers()
        left = size - start
        try:
            while left > 0:
                n = min(100_000, left); self.wfile.write(b"x" * n); self.wfile.flush(); left -= n; time.sleep(0.05)
        except OSError: pass

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 8155), H).serve_forever()
