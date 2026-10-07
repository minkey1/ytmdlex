"""Local download server. Run: python server.py
Requires: pip install yt-dlp   (and ffmpeg on PATH)
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from pathlib import Path

import yt_dlp

PORT = 9595
ALLOWED_HOSTS = {"music.youtube.com", "www.youtube.com", "youtube.com", "youtu.be"}
MUSIC_DIR = Path.home() / "Music"

OPTS = {
    "paths": {"home": str(MUSIC_DIR)},
    "outtmpl": "%(artist,uploader)s - %(title)s.%(ext)s",
    "noplaylist": True,
    "format": "bestaudio/best",
    "writethumbnail": True,
    "postprocessors": [
        {"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "0"},
        {"key": "FFmpegMetadata"},
        {"key": "EmbedThumbnail"},
    ],
    "postprocessor_args": {
        "thumbnailsconvertor+ffmpeg_o": [
            "-c:v", "png",
            "-vf", "crop='if(gt(ih,iw),iw,ih)':'if(gt(iw,ih),ih,iw)'",
        ]
    },
}

def run(url):
    try:
        with yt_dlp.YoutubeDL(OPTS) as ydl:
            info = ydl.extract_info(url, download=False)
            square = [
                t for t in info.get("thumbnails", [])
                if t.get("width") and t.get("width") == t.get("height")
            ]
            if square:
                info["thumbnails"] = [max(square, key=lambda t: t["width"])]
                print("Using square thumbnail:", info["thumbnails"][0]["width"], "x", info["thumbnails"][0]["height"])
            else:
                print("No square thumbnail available, using default")
            ydl.process_ie_result(info, download=True)
        print("✔ Finished:", url)
    except Exception as e:
        print("Download failed:", e)


class Handler(BaseHTTPRequestHandler):
    def _reply(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/download":
            return self._reply(404, {"error": "not found"})
        try:
            length = int(self.headers.get("Content-Length", 0))
            url = json.loads(self.rfile.read(length))["url"]
        except Exception:
            return self._reply(400, {"error": "bad request"})
        if urlparse(url).hostname not in ALLOWED_HOSTS:
            return self._reply(400, {"error": "not a YouTube URL"})
        threading.Thread(target=run, args=(url,), daemon=True).start()
        self._reply(202, {"status": "started"})


if __name__ == "__main__":
    print(f"Listening on http://127.0.0.1:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
