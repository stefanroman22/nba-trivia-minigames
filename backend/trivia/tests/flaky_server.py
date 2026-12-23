"""A local HTTP server that fails on cue, for the publisher and verify_game_data tests."""
import threading
from collections import Counter
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class FlakyServer(ThreadingHTTPServer):
    """``files``: {"/path": bytes}. ``script``: {"/path": [step, ...]}, one step per request,
    the last one repeating: 200 (serve the file), an error status, "drop" (close without an
    answer) or "short" (fewer bytes than announced). Any other path answers 200 or 404."""

    daemon_threads = True

    def __init__(self, files, script=None):
        super().__init__(("127.0.0.1", 0), _Handler)
        self.files, self.script, self.hits, self.lock = files, script or {}, Counter(), threading.Lock()
        self.requests = []  # (path with its query, Cache-Control)

    @property
    def base(self):
        return f"http://127.0.0.1:{self.server_address[1]}"

    def step(self, path):
        with self.lock:
            steps = self.script.get(path) or [200]
            step = steps[min(self.hits[path], len(steps) - 1)]
            self.hits[path] += 1
            return step


class _Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        self.server.requests.append((self.path, self.headers.get("Cache-Control")))
        step = self.server.step(path)
        if step == "drop":
            self.close_connection = True
            return
        body = self.server.files.get(path)
        status = 404 if step == 200 and body is None else 200 if step == "short" else step
        body = (body or b"") if status == 200 else b""
        self.send_response(status)
        self.send_header("Content-Length", str(len(body) + (10 if step == "short" else 0)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


@contextmanager
def flaky_server(files, script=None):
    server = FlakyServer(files, script)
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
