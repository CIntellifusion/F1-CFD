"""Loopback-only static preview with single-range support for video seeking."""
import re
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

DOCS = Path(__file__).resolve().parents[1] / "docs"


class Handler(SimpleHTTPRequestHandler):
    def list_directory(self, path):
        self.send_error(404)

    def send_head(self):
        target = Path(self.translate_path(self.path)).resolve()
        if not target.is_relative_to(DOCS):
            self.send_error(404)
            return
        self.remaining = None
        if urlsplit(self.path).path != "/tour.mp4":
            return super().send_head()
        n = target.stat().st_size
        spec = self.headers.get("Range", "")
        bounds = re.fullmatch(r"bytes=(\d*)-(\d*)", spec)
        if not bounds or not any(bounds.groups()):
            self.send_response(200)
            start, end = 0, n-1
        else:
            a, b = bounds.groups()
            start = int(a) if a else max(0,n-int(b))
            end = min(int(b),n-1) if a and b else n-1
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range",f"bytes */{n}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range",f"bytes {start}-{end}/{n}")
        self.remaining = end-start+1
        self.send_header("Content-Type","video/mp4")
        self.send_header("Accept-Ranges","bytes")
        self.send_header("Content-Length",str(self.remaining))
        self.end_headers()
        f = target.open("rb")
        f.seek(start)
        return f

    def copyfile(self, source, outputfile):
        try:
            if self.remaining is None:
                return super().copyfile(source,outputfile)
            while self.remaining:
                block = source.read(min(self.remaining,65536))
                if not block:
                    break
                outputfile.write(block)
                self.remaining -= len(block)
        except (ConnectionResetError, BrokenPipeError):
            pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    os.chdir(DOCS)
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"http://127.0.0.1:{port}/", flush=True)
        server.serve_forever()
