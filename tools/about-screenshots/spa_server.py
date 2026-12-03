# Serves a built site for capture.js, answering any path that is not a file with index.html, as
# Netlify does (netlify.toml), so the app's own routes such as /start load. Usage: spa_server.py <dir> <port>
import http.server, os, sys
root = sys.argv[1]; port = int(sys.argv[2])
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=root, **k)
    def send_head(s):
        p = s.translate_path(s.path)
        if not os.path.exists(p): s.path = '/index.html'
        return super().send_head()
    def log_message(s, *a): pass
http.server.ThreadingHTTPServer(('', port), H).serve_forever()
