#!/usr/bin/env python3
"""Local dev server for the game: python3 serve.py [port]"""
import os, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
os.chdir(os.path.dirname(os.path.abspath(__file__)))
class H(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.hdr': 'application/octet-stream', '.fbx': 'application/octet-stream'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache'); super().end_headers()
    def send_head(self):
        parts = os.path.relpath(self.translate_path(self.path), os.getcwd()).split(os.sep)
        if any(p[:1] in ('.', '_') and p != '.' for p in parts): return self.send_error(404)
        return super().send_head()
    def log_message(self, *a): pass
port = int(sys.argv[1] if len(sys.argv) > 1 else os.environ.get('PORT') or 8124)
print(f'Blutgrätsche läuft auf http://localhost:{port}', flush=True)
ThreadingHTTPServer.request_queue_size = 128  # Browser fragen beim Start viele Dateien auf einmal an
ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
