"""Local download server. Run: python server.py
Requires: pip install yt-dlp   (and ffmpeg on PATH)

  music.youtube.com -> mp3 in ~/Music
  youtube.com       -> mkv in ~/Videos (quality chosen in the page)
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import yt_dlp

PORT = 9595
MUSIC_DIR = Path.home() / "Music"
VIDEO_DIR = Path.home() / "Videos"
MUSIC_HOST = "music.youtube.com"
VIDEO_HOSTS = {"www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"}

MUSIC_OPTS = {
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
    # center-crop the thumbnail to a square before embedding
    "postprocessor_args": {
        "thumbnailsconvertor+ffmpeg_o": [
            "-c:v", "png",
            "-vf", "crop='if(gt(ih,iw),iw,ih)':'if(gt(iw,ih),ih,iw)'",
        ]
    },
}


def video_opts(height):
    return {
        "paths": {"home": str(VIDEO_DIR)},
        "outtmpl": "%(title)s [%(height)sp].%(ext)s",
        "noplaylist": True,
        # best video at or below the chosen height, falling back to lower ones
        "format": f"bestvideo[height<={height}]+bestaudio/best[height<={height}]/best",
        "merge_output_format": "mkv",
        "postprocessors": [
            {"key": "FFmpegVideoRemuxer", "preferedformat": "mkv"},
            {"key": "FFmpegMetadata"},
        ],
    }


def run_music(url):
    try:
        with yt_dlp.YoutubeDL(MUSIC_OPTS) as ydl:
            info = ydl.extract_info(url, download=False)
            # prefer the largest square thumbnail if one exists
            square = [
                t for t in info.get("thumbnails", [])
                if t.get("width") and t.get("width") == t.get("height")
            ]
            if square:
                info["thumbnails"] = [max(square, key=lambda t: t["width"])]
                print("Using square thumbnail:", info["thumbnails"][0]["width"])
            else:
                print("No square thumbnail available, using default")
            ydl.process_ie_result(info, download=True)
        print("✔ Finished:", url)
    except Exception as e:
        print("Download failed:", e)


def run_video(url, height):
    try:
        with yt_dlp.YoutubeDL(video_opts(height)) as ydl:
            ydl.download([url])
        print("✔ Finished:", url, f"({height}p max)")
    except Exception as e:
        print("Download failed:", e)


def list_heights(url):
    opts = {"quiet": True, "noplaylist": True, "skip_download": True}
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)
    heights = sorted(
        {
            f["height"]
            for f in info.get("formats", [])
            if f.get("height") and f.get("vcodec") not in (None, "none")
        },
        reverse=True,
    )
    return {"title": info.get("title", ""), "heights": heights}


class Handler(BaseHTTPRequestHandler):
    def _reply(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(length))

    def do_POST(self):
        try:
            data = self._read_json()
            url = data["url"]
            host = urlparse(url).hostname
        except Exception:
            return self._reply(400, {"error": "bad request"})

        if host != MUSIC_HOST and host not in VIDEO_HOSTS:
            return self._reply(400, {"error": "not a YouTube URL"})

        if self.path == "/formats":
            if host == MUSIC_HOST:
                return self._reply(400, {"error": "music is audio only"})
            try:
                return self._reply(200, list_heights(url))
            except Exception as e:
                return self._reply(500, {"error": str(e)})

        if self.path == "/download":
            if host == MUSIC_HOST:
                threading.Thread(target=run_music, args=(url,), daemon=True).start()
                return self._reply(202, {"status": "started"})
            try:
                height = int(data["height"])
                assert 100 <= height <= 4320
            except Exception:
                return self._reply(400, {"error": "bad height"})
            threading.Thread(target=run_video, args=(url, height), daemon=True).start()
            return self._reply(202, {"status": "started"})

        self._reply(404, {"error": "not found"})


if __name__ == "__main__":
    print(f"Listening on http://127.0.0.1:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
