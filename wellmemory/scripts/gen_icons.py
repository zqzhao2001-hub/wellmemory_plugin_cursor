#!/usr/bin/env python3
"""生成 WellMemory 的图标（纯标准库 PNG，避免 PIL 依赖）。"""
import struct, zlib, os

OUT_DIR = os.path.join(os.path.dirname(__file__), '..', 'icons')

def png(width, height, pixels):
    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data +
                struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))
    sig = b'\x89PNG\r\n\x1a\n'
    ihdr = struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)  # RGBA
    raw = b''.join(b'\x00' + bytes(row) for row in pixels)
    idat = zlib.compress(raw, 9)
    return sig + chunk(b'IHDR', ihdr) + chunk(b'IDAT', idat) + chunk(b'IEND', b'')

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

C1 = (91, 141, 239)   # blue
C2 = (138, 91, 255)   # purple

def make_icon(size):
    cx, cy = size / 2, size / 2
    radius = size * 0.5
    inner_r = size * 0.46
    pixels = []
    for y in range(size):
        row = []
        for x in range(size):
            dx, dy = x - cx + 0.5, y - cy + 0.5
            d = (dx * dx + dy * dy) ** 0.5
            if d > radius:
                row.extend([0, 0, 0, 0])
                continue
            t = (x + y) / (2 * size)
            color = lerp(C1, C2, t)
            alpha = 255
            # rim 抗锯齿
            if d > radius - 1.0:
                alpha = int(255 * (radius - d))
                if alpha < 0: alpha = 0
            row.extend([color[0], color[1], color[2], alpha])
        pixels.append(row)
    # 在中心画一个白色 W：用三条粗斜线模拟
    stroke = max(1, int(size * 0.08))
    half_w = size * 0.28
    half_h = size * 0.20
    # W 的四条线：左下→上中下→右下；用四段路径绘制
    pts = [
        (cx - half_w, cy - half_h),
        (cx - half_w * 0.4, cy + half_h),
        (cx, cy - half_h * 0.2),
        (cx + half_w * 0.4, cy + half_h),
        (cx + half_w, cy - half_h),
    ]
    def draw_seg(p1, p2):
        x1, y1 = p1; x2, y2 = p2
        steps = int(max(abs(x2 - x1), abs(y2 - y1)) * 4) + 1
        for i in range(steps + 1):
            tt = i / steps
            x = x1 + (x2 - x1) * tt
            y = y1 + (y2 - y1) * tt
            for dy in range(-stroke, stroke + 1):
                for dx in range(-stroke, stroke + 1):
                    if dx * dx + dy * dy > stroke * stroke: continue
                    px, py = int(round(x + dx)), int(round(y + dy))
                    if 0 <= px < size and 0 <= py < size:
                        idx = px * 4
                        # 仅当圆内
                        ddx, ddy = px - cx + 0.5, py - cy + 0.5
                        if (ddx * ddx + ddy * ddy) ** 0.5 <= inner_r:
                            pixels[py][idx] = 255
                            pixels[py][idx + 1] = 255
                            pixels[py][idx + 2] = 255
                            pixels[py][idx + 3] = 255
    for i in range(len(pts) - 1):
        draw_seg(pts[i], pts[i + 1])
    return png(size, size, pixels)

def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for s in (16, 32, 48, 128):
        path = os.path.join(OUT_DIR, f'icon{s}.png')
        with open(path, 'wb') as f:
            f.write(make_icon(s))
        print('wrote', path)

if __name__ == '__main__':
    main()
