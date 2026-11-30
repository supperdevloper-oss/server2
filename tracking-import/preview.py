#!/usr/bin/env python3
"""Serve only the public converter. No upload, PHP, account, repo or data routes."""
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zipfile import ZipFile

ARCHIVE = Path(__file__).resolve().parents[1] / 'downloads/Digylog-Excel-vers-CRM.zip'
with ZipFile(ARCHIVE) as z:
    PAGE = z.read('Ouvrir-Tracking.html')


class Page(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_HEAD(self):
        if self.path.partition('?')[0] != '/':
            self.send_error(404)
            return False
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(PAGE)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Robots-Tag', 'noindex, nofollow')
        self.end_headers()
        return True

    def do_GET(self):
        if self.do_HEAD():
            self.wfile.write(PAGE)

    def do_POST(self):
        self.send_error(405)


if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0', int(os.getenv('PORT', '4181'))), Page).serve_forever()
