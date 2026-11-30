"""Versi 2.1.9 (pemilik: "jangan diberi tanda demo"): hapus tanda demo dari teks data contoh web demo.
Dipakai sekali pada berkas repo (dataset + SQL demo); aturan yang sama ada di supabase/demo/v219.sql untuk database
demo yang berjalan. Baris komentar (// /* * --) tidak diubah. Nama berkas PDF contoh dan storage_path tidak diubah."""
import re, sys

LINE_RULES = [
    (re.compile(r' ?\((?:demo|DEMO)\)'), ''),          # "... (demo)"
    (re.compile(r' ?\(fiktif\)'), ''),                  # "... (fiktif)"
    (re.compile(r'DEMO-LOT-'), 'LOT-'),                 # nomor lot
    (re.compile(r'(["\'])DEMO/'), r'\1'),               # nomor referensi "DEMO/AT/001" -> "AT/001"
    (re.compile(r'PHST-DEMO\.docx'), 'PHST-HARIAN.docx'),
    (re.compile(r'(/\d{4})-DEMO\b'), r'\1'),            # nomor dokumen ".../2026-DEMO"
]
AUTHOR_TS = ('{ n: 3, d: 0, t: "08:00", by: ACC.kabuzen,', '{ n: 3, d: 0, t: "08:00", by: ACC.rizky,')
AUTHOR_SQL = ("'08:00', v_kab, 'biasa', 'Pengisian air tawar", "'08:00', v_rizky, 'biasa', 'Pengisian air tawar")
NIGHT_SQL = re.compile(r"\\n'\n\s*\|\| '\(Perintah Malam contoh — demo\)'")
NIGHT_TS = re.compile(r'\n\s*"\(Perintah Malam contoh — demo\)",')

def is_comment(line):
    s = line.lstrip()
    return s.startswith(('//', '/*', '* ', '*/', '--')) or s == '*'

def transform(text):
    text = NIGHT_SQL.sub("'", text)
    text = NIGHT_TS.sub('', text)
    text = text.replace(*AUTHOR_TS).replace(*AUTHOR_SQL)
    out = []
    for line in text.split('\n'):
        if not is_comment(line):
            for rx, rep in LINE_RULES:
                line = rx.sub(rep, line)
        out.append(line)
    return '\n'.join(out)

if __name__ == '__main__':
    for path in sys.argv[1:]:
        src = open(path, encoding='utf-8').read()
        dst = transform(src)
        if dst != src:
            open(path, 'w', encoding='utf-8').write(dst)
        print(path, 'changed' if dst != src else 'unchanged')
