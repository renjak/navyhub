#!/usr/bin/env bash
# Render the whole scene in N parallel browser processes and join the parts (each part is encoded on its own and starts
# with a key frame, so the join is a stream copy). Usage: [RESUME=1] render-par.sh OUT_DIR [N=4] [FROM=0] [TO=TL.end] [FPS=60]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; OUT="$1"; N="${2:-4}"; FROM="${3:-0}"; TO="${4:-}"; FPS="${5:-60}"
mkdir -p "$OUT"
if [ -z "$TO" ]; then TO=$(node -e 'global.window={};require(process.argv[1]+"/data.js");const p=window.DATA.plan;console.log(p[p.length-1].end)' "$HERE"); fi
python3 - "$FROM" "$TO" "$N" "$FPS" > "$OUT/parts.txt" <<'PY'
import sys
a, b, n, fps = float(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
f0, f1 = round(a * fps), round(b * fps); step = (f1 - f0) // n
for i in range(n):
    s = f0 + i * step; e = f1 if i == n - 1 else f0 + (i + 1) * step
    print(i, s / fps, e / fps)
PY
pids=()
while read -r i s e; do
  mkdir -p "$OUT/p$i"
  # RESUME=1: a part whose MP4 is already complete is kept; an unfinished one continues from the frames on disk
  if [ -n "${RESUME:-}" ] && [ -s "$OUT/p$i/part.mp4" ]; then
    have=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/p$i/part.mp4" 2>/dev/null || echo 0)
    if python3 -c "import sys; sys.exit(0 if float('${have:-0}' or 0) >= ($e - $s) - 0.05 else 1)"; then echo "part $i complete, kept"; continue; fi
  fi
  ( OUT_DIR="$OUT/p$i" FPS="$FPS" node "$HERE/render.js" video "$s" "$e" "$OUT/p$i/part.mp4" >> "$OUT/p$i/log.txt" 2>&1 ) &
  pids+=($!)
done < "$OUT/parts.txt"
fail=0; for p in "${pids[@]}"; do wait "$p" || fail=1; done
[ "$fail" = 0 ] || { echo "a render part failed"; tail -3 "$OUT"/p*/log.txt; exit 1; }
: > "$OUT/list.txt"; while read -r i s e; do echo "file '$OUT/p$i/part.mp4'" >> "$OUT/list.txt"; done < "$OUT/parts.txt"
ffmpeg -y -loglevel error -f concat -safe 0 -i "$OUT/list.txt" -c copy -movflags +faststart "$OUT/video.mp4"
[ -n "${KEEP_FRAMES:-}" ] || rm -rf "$OUT"/p*/frames
echo "wrote $OUT/video.mp4"; ffprobe -v error -show_entries format=duration,size -of default=nw=1 "$OUT/video.mp4"
