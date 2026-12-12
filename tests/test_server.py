"""Run with: python3 -m unittest discover -s tests"""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class LocalServiceTests(unittest.TestCase):
    def request(self, path, body=b''):
        handler = object.__new__(server.Handler)
        handler.path = path
        handler.headers = {'Content-Length': str(len(body))}
        handler.rfile = io.BytesIO(body)
        handler.wfile = io.BytesIO()
        handler.status = None
        handler.response_headers = {}
        handler.send_response = lambda status: setattr(handler, 'status', status)
        handler.send_header = lambda k, v: handler.response_headers.update({k: v})
        handler.end_headers = lambda: None
        handler.send_error = lambda status, *args: setattr(handler, 'status', status)
        return handler

    def test_page_and_assets(self):
        for path, content_type in [('/', 'text/html'), ('/recorder.js', 'text/javascript'), ('/recorder.css', 'text/css')]:
            with self.subTest(path=path):
                request = self.request(path)
                request.do_GET()
                self.assertEqual(request.status, 200)
                self.assertTrue(request.response_headers['Content-Type'].startswith(content_type))
                self.assertTrue(request.wfile.getvalue())

    def test_private_files_are_not_served(self):
        for path in ['/server.py', '/.env', '/../server.py', '/%2e%2e/server.py']:
            with self.subTest(path=path):
                request = self.request(path)
                request.do_GET()
                self.assertEqual(request.status, 404)

    def test_invalid_profile_rejected(self):
        request = self.request('/convert?profile=invalid', b'data')
        request.do_POST()
        self.assertEqual(request.status, 400)
        self.assertIn('error', json.loads(request.wfile.getvalue()))

    def test_missing_encoder_returns_actionable_error(self):
        request = self.request('/convert?profile=compact', b'data')
        with patch.object(server, 'executable', side_effect=ValueError('找不到本机转换工具 ffmpeg')):
            request.do_POST()
        self.assertEqual(request.status, 500)
        self.assertIn('FFmpeg', json.loads(request.wfile.getvalue())['error'])

    def test_compact_profile_applies_bitrate_limits(self):
        request = self.request('/convert?profile=compact', b'data')
        commands = []

        def encode(command, **kwargs):
            commands.append(command)
            Path(command[-1]).write_bytes(b'encoded-video')
            return type('Result', (), {'returncode': 0})()

        with patch.object(server, 'executable', return_value='ffmpeg'), patch.object(server.subprocess, 'run', side_effect=encode):
            request.do_POST()
        self.assertEqual(request.status, 200)
        command = commands[0]
        self.assertEqual(command[command.index('-maxrate') + 1], '1200k')
        self.assertEqual(command[command.index('-c:v') + 1], 'libx264')
        self.assertEqual(request.response_headers['Content-Type'], 'video/mp4')

    def test_unsupported_import_rejected(self):
        request = self.request('/import?ext=exe', b'data')
        request.do_POST()
        self.assertEqual(request.status, 400)


if __name__ == '__main__':
    unittest.main()
