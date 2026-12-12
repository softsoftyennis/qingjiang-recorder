from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import subprocess, tempfile, os, shutil, webbrowser, argparse, json, uuid, re, sys
from urllib.parse import parse_qs
from urllib.parse import urlsplit, unquote
ROOT = Path(__file__).resolve().parent
ASSETS = tempfile.TemporaryDirectory(prefix='ppt-recorder-')
def executable(name):
    choices = [shutil.which(name), '/opt/homebrew/bin/' + name, '/usr/local/bin/' + name, '/opt/anaconda3/bin/' + name]
    if name == 'soffice':
        choices.extend(['/Applications/LibreOffice.app/Contents/MacOS/soffice',
            str(Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'LibreOffice/program/soffice.exe')])
    if sys.platform == 'darwin':
        runtime = Path.home() / '.cache/codex-runtimes/codex-primary-runtime/dependencies/bin/override'
        choices.append(runtime / name)
    for value in choices:
        if value and Path(value).is_file() and os.access(value, os.X_OK):
            return str(value)
    if name == 'soffice':
        raise ValueError('导入 PPT 需要 LibreOffice。请安装后重试，或将课件导出为 PDF 再导入。')
    if name in ('pdfinfo', 'pdftoppm'):
        raise ValueError('导入课件需要 Poppler。请按 README 安装，并确认 pdfinfo 和 pdftoppm 可用。')
    raise ValueError('找不到本机转换工具 ' + name)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path in ('/', '/index.html', '/錄製PPT人像.html'):
            page = ROOT / 'index.html'
            if not page.is_file():
                self.send_error(500, 'Recorder HTML is missing from the app folder')
                return
            data = page.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(data)
        elif path == '/health':
            data = b'{"app":"ppt-recorder","version":4}'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        elif path in ('/recorder.js', '/recorder.css'):
            data = (ROOT / path[1:]).read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/javascript; charset=utf-8' if path.endswith('.js') else 'text/css; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers(); self.wfile.write(data)
        elif re.fullmatch(r'/slides/[a-f0-9]{32}/page-\d+\.jpg', path):
            asset = Path(ASSETS.name) / path[len('/slides/'):]
            if not asset.is_file(): self.send_error(404); return
            data = asset.read_bytes()
            self.send_response(200); self.send_header('Content-Type', 'image/jpeg')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers(); self.wfile.write(data)
        else:
            self.send_error(404)

    def json_response(self, value, code=200):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers(); self.wfile.write(data)

    def import_slides(self):
        extension = parse_qs(urlsplit(self.path).query).get('ext', [''])[0].lower()
        if extension not in ('ppt', 'pptx', 'pdf'):
            self.json_response({'error':'请选择 PPT、PPTX 或 PDF 文件'},400); return
        length = int(self.headers.get('Content-Length',0))
        if not 0 < length <= 150 * 1024 * 1024:
            self.json_response({'error':'课件文件请控制在 150 MB 以内'},413); return
        key = uuid.uuid4().hex
        folder = Path(ASSETS.name) / key
        folder.mkdir()
        try:
            with tempfile.TemporaryDirectory(prefix='ppt-import-') as temp:
                source = Path(temp) / ('slides.' + extension)
                with source.open('wb') as f:
                    remaining = length
                    while remaining:
                        chunk = self.rfile.read(min(1024*1024,remaining))
                        if not chunk: raise ValueError('文件上传中断，请重试')
                        f.write(chunk); remaining -= len(chunk)
                pdf = source
                if extension != 'pdf':
                    profile = (Path(temp) / 'profile').as_uri()
                    result = subprocess.run([executable('soffice'), '-env:UserInstallation='+profile,
                        '--headless','--convert-to','pdf','--outdir',temp,str(source)],capture_output=True,timeout=180)
                    pdf = Path(temp) / 'slides.pdf'
                    if result.returncode or not pdf.is_file():
                        raise ValueError('PPT 转换失败，请检查文件是否加密；也可先导出 PDF 再导入')
                info = subprocess.run([executable('pdfinfo'),str(pdf)],capture_output=True,text=True,timeout=20)
                match = re.search(r'Pages:\s+(\d+)',info.stdout)
                if not match: raise ValueError('无法读取课件，请检查文件是否损坏或加密')
                if int(match.group(1)) > 300: raise ValueError('每次最多导入 300 页，请拆分课件')
                result = subprocess.run([executable('pdftoppm'),'-jpeg','-jpegopt','quality=90',
                    '-scale-to','1920',str(pdf),str(folder/'page')],capture_output=True,timeout=180)
                pages = sorted(folder.glob('page-*.jpg'),key=lambda f:int(f.stem.split('-')[-1]))
                if result.returncode or not pages: raise ValueError('课件页面转换失败，请重试')
            self.json_response({'slides':['/slides/'+key+'/'+f.name for f in pages]})
        except (ValueError, OSError, subprocess.TimeoutExpired) as error:
            shutil.rmtree(folder,ignore_errors=True)
            self.json_response({'error':str(error) if not isinstance(error,subprocess.TimeoutExpired) else '课件转换超时，请拆分后重试'},400)

    def do_POST(self):
        if urlsplit(self.path).path == '/import':
            self.import_slides(); return
        if urlsplit(self.path).path != '/convert': self.send_error(404); return
        profile = parse_qs(urlsplit(self.path).query).get('profile', ['compact'])[0]
        profiles = {
            'compact': {'maxrate': '1200k', 'bufsize': '2400k', 'crf': '23', 'audio': '96k'},
            'balanced': {'maxrate': '2400k', 'bufsize': '4800k', 'crf': '22', 'audio': '128k'},
            'clear': {'maxrate': '4000k', 'bufsize': '8000k', 'crf': '20', 'audio': '128k'},
        }
        if profile not in profiles:
            self.json_response({'error': '请选择有效的视频体积档位'}, 400); return
        settings = profiles[profile]
        length = int(self.headers.get('Content-Length', 0))
        if not 0 < length < 2_000_000_000: self.send_error(413); return
        with tempfile.TemporaryDirectory() as d:
            src, dst = Path(d)/'input.webm', Path(d)/'output.mp4'
            with src.open('wb') as f:
                remaining = length
                while remaining:
                    chunk = self.rfile.read(min(1024*1024, remaining))
                    if not chunk: break
                    f.write(chunk); remaining -= len(chunk)
            if remaining: self.send_error(400); return
            try:
                ffmpeg = executable('ffmpeg')
            except ValueError as error:
                self.json_response({'error': str(error) + '，请先安装 FFmpeg 并加入 PATH'}, 500)
                return
            # Constrained quality: static slides use fewer bits; motion has a bitrate ceiling.
            # Use the same limits for every export rather than an uncapped fallback.
            command = [ffmpeg, '-hide_banner', '-loglevel', 'error', '-y', '-i', str(src),
                '-map', '0:v:0', '-map', '0:a:0?',
                '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-r', '25',
                '-c:v', 'libx264', '-preset', 'fast', '-crf', settings['crf'],
                '-maxrate', settings['maxrate'], '-bufsize', settings['bufsize'],
                '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', settings['audio'],
                '-movflags', '+faststart', str(dst)]
            try:
                p = subprocess.run(command, capture_output=True)
            except OSError:
                self.json_response({'error': '无法启动 FFmpeg，请检查安装与执行权限'}, 500)
                return
            if p.returncode:
                self.json_response({'error': '视频压缩失败，请确认文件可正常播放，且 FFmpeg 支持 libx264'}, 500); return
            self.send_response(200); self.send_header('Content-Type','video/mp4'); self.send_header('Content-Length',str(dst.stat().st_size)); self.end_headers()
            with dst.open('rb') as f: shutil.copyfileobj(f,self.wfile)
    def log_message(self, format, *args): print(format % args)
if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--no-browser', action='store_true')
    parser.add_argument('--port', type=int, default=0)
    args = parser.parse_args()
    # Use an available local port so older running copies cannot intercept requests.
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    url = 'http://127.0.0.1:%s/' % server.server_address[1]
    print('錄製器已啟動：' + url, flush=True)
    print('請保持此終端機視窗開啟；結束服務可按 Control+C。', flush=True)
    if not args.no_browser:
        if sys.platform == 'darwin':
            opened = subprocess.run(['open', '-a', 'Google Chrome', url], capture_output=True)
            if opened.returncode:
                webbrowser.open(url)
        else:
            webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
