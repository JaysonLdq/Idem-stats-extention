#!/usr/bin/env python3
# Génère les 3 icônes de l'extension à partir du logo du design PODIUM :
# fond carbone + 3 barres argent/accent/bronze + une pastille accent au-dessus.
# Reproduit le SVG du __bundler_thumbnail livré dans le bundle de design.
#
# Utilisé par build.sh si les PNGs sont absents. Standalone : `python3 generate.py`.

import os, struct, zlib

HERE = os.path.dirname(__file__)

# Tokens du design (voir Idem-stats-kotlin/.../Color.kt + design.css)
BG     = (0x0B, 0x0D, 0x10)   # --bg
ACCENT = (0xD6, 0xFF, 0x3D)   # --accent
SILVER = (0xC7, 0xD0, 0xDA)   # --silver
BRONZE = (0xE0, 0x8A, 0x4B)   # --bronze

# Coordonnées du thumbnail SVG (espace 100x100), reprises telles quelles.
RECTS = [
    # (x, y, w, h, color)  — l'ordre = ordre de superposition (les premiers sont dessous)
    (38, 40, 12, 38, ACCENT),  # barre centrale
    (24, 52, 12, 26, SILVER),  # barre gauche
    (52, 58, 12, 20, BRONZE),  # barre droite
]
CIRCLE = (44, 30, 6, ACCENT)   # (cx, cy, r, color) — pastille au-dessus

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

def make_png(w, h, pixel_at):
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)  # 8-bit RGB
    raw = bytearray()
    for y in range(h):
        raw.append(0)  # filter byte (None)
        for x in range(w):
            raw.extend(pixel_at(x, y))
    return sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")

def pixel_fn(w, h):
    # Mappe les coords pixel vers l'espace 0..100 du SVG
    def at(x, y):
        sx = (x + 0.5) * 100.0 / w
        sy = (y + 0.5) * 100.0 / h
        cx, cy, r, ccol = CIRCLE
        if (sx - cx) ** 2 + (sy - cy) ** 2 <= r * r:
            return ccol
        for rx, ry, rw, rh, rcol in RECTS:
            if rx <= sx < rx + rw and ry <= sy < ry + rh:
                return rcol
        return BG
    return at

def main():
    for size in (16, 48, 128):
        png = make_png(size, size, pixel_fn(size, size))
        out = os.path.join(HERE, f"icon{size}.png")
        with open(out, "wb") as f:
            f.write(png)
        print(f"✓ {out} ({size}x{size}, {len(png)} bytes)")

if __name__ == "__main__":
    main()
