#!/usr/bin/env bash
# Final encodes: 1080p60 and 720p60 H.264 + AAC, light denoise (the film grain would eat the bitrate), the SRT as a soft subtitle track.
# Usage: encode.sh VIDEO.mp4 MIX.wav SUBS.srt OUT_DIR [BASENAME=panduan-alnav-dms]
set -euo pipefail
V="$1"; A="$2"; S="$3"; OUT="$4"; B="${5:-panduan-alnav-dms}"; mkdir -p "$OUT"
DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$V")"
META=(-metadata "title=Modul Pelatihan Penggunaan ALNAV DMS" -metadata "artist=KRI ALAMANG-644" -metadata:s:a:0 language=ind -metadata:s:s:0 language=ind -metadata:s:s:0 title=Indonesia)
common=(-c:v libx264 -preset medium -x264-params aq-mode=3 -pix_fmt yuv420p -profile:v high -movflags +faststart -c:a aac -b:a 256k -ac 2 -c:s mov_text)
ffmpeg -y -loglevel error -i "$V" -i "$A" -i "$S" -map 0:v -map 1:a -map 2:s -vf "hqdn3d=1.5:1.5:6:6" -crf 24 -level 4.2 "${common[@]}" -t "$DUR" "${META[@]}" "$OUT/$B-1080p.mp4"
ffmpeg -y -loglevel error -i "$V" -i "$A" -i "$S" -map 0:v -map 1:a -map 2:s -vf "hqdn3d=1.5:1.5:6:6,scale=1280:720:flags=lanczos" -crf 23 -level 4.1 "${common[@]}" -t "$DUR" "${META[@]}" "$OUT/$B-720p.mp4"
cp "$S" "$OUT/$B.srt"
ls -la "$OUT"
