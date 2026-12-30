#!/usr/bin/env python3
"""Turns raw app screenshots into Google Play store art.

Reads a JSON job list (written by build-release.mjs) and makes:
  - captioned device-frame screenshots (phone, 7-inch tablet, 10-inch tablet, Chromebook)
  - the 1024x500 feature graphic (no alpha, everything inside the 924x400 safe zone)
  - the 512x512 hi-res icon from the site's own icon, full square bleed

Every output is RGB (no transparency) except the icon, which Play wants as 32-bit PNG.
Usage: python3 compose_store_art.py jobs.json
"""
import json
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

FONT_DIRS = ['/usr/share/fonts/opentype/inter', '/usr/share/fonts/truetype/inter',
             '/usr/share/fonts/truetype/dejavu']


def font(weight, size):
    names = {'bold': ['Inter-Bold.otf', 'Inter-Bold.ttf', 'DejaVuSans-Bold.ttf'],
             'semi': ['Inter-SemiBold.otf', 'Inter-SemiBold.ttf', 'DejaVuSans-Bold.ttf'],
             'reg': ['Inter-Regular.otf', 'Inter-Regular.ttf', 'DejaVuSans.ttf']}[weight]
    for d in FONT_DIRS:
        for n in names:
            p = os.path.join(d, n)
            if os.path.exists(p):
                return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(w, h, top, bottom):
    """Diagonal two-colour gradient with two soft light glows, like modern store art."""
    base = Image.new('RGB', (w, h), top)
    side = int((w * w + h * h) ** 0.5) + 2
    mask = Image.linear_gradient('L').resize((side, side)).rotate(25, resample=Image.BICUBIC)
    mask = mask.crop(((side - w) // 2, (side - h) // 2, (side - w) // 2 + w, (side - h) // 2 + h))
    base = Image.composite(Image.new('RGB', (w, h), bottom), base, mask)
    glow = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(glow)
    r = int(max(w, h) * 0.45)
    d.ellipse((int(w * 0.75) - r, int(h * 0.05) - r, int(w * 0.75) + r, int(h * 0.05) + r), fill=70)
    d.ellipse((int(w * 0.05) - r, int(h * 0.95) - r, int(w * 0.05) + r, int(h * 0.95) + r), fill=45)
    glow = glow.filter(ImageFilter.GaussianBlur(r // 2))
    return Image.composite(Image.new('RGB', (w, h), (255, 255, 255)), base, glow)


def rounded_mask(size, radius):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return m


def cover(img, size):
    """Scale to fill size, keeping the top of the page (headers matter more than footers)."""
    iw, ih = img.size
    s = max(size[0] / iw, size[1] / ih)
    img = img.resize((max(1, round(iw * s)), max(1, round(ih * s))), Image.LANCZOS)
    left = (img.width - size[0]) // 2
    return img.crop((left, 0, left + size[0], size[1]))


def shadow(canvas, box, radius, blur, opacity, offset):
    sh = Image.new('L', canvas.size, 0)
    x0, y0, x1, y1 = box
    ImageDraw.Draw(sh).rounded_rectangle((x0, y0 + offset, x1, y1 + offset), radius=radius, fill=opacity)
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    canvas.paste(Image.new('RGB', canvas.size, (5, 15, 40)), (0, 0), sh)


def device(screen, kind, scale):
    """Draws a dark device body around the screen. Returns RGBA image and screen offset."""
    sw, sh = screen.size
    if kind == 'laptop':
        bez = round(18 * scale)
        body_w, body_h = sw + bez * 2, sh + bez * 2
        lid = Image.new('RGBA', (body_w, body_h), (0, 0, 0, 0))
        ImageDraw.Draw(lid).rounded_rectangle((0, 0, body_w - 1, body_h - 1), radius=round(22 * scale), fill=(22, 27, 38, 255))
        lid.paste(screen, (bez, bez), rounded_mask(screen.size, round(6 * scale)))
        base_h = round(26 * scale)
        base_w = round(body_w * 1.16)
        out = Image.new('RGBA', (base_w, body_h + base_h), (0, 0, 0, 0))
        out.paste(lid, ((base_w - body_w) // 2, 0), lid)
        d = ImageDraw.Draw(out)
        d.rounded_rectangle((0, body_h - 2, base_w - 1, body_h + base_h - 1), radius=round(12 * scale), fill=(196, 202, 212, 255))
        notch = round(body_w * 0.16)
        d.rounded_rectangle(((base_w - notch) // 2, body_h - 2, (base_w + notch) // 2, body_h + round(8 * scale)),
                            radius=round(6 * scale), fill=(150, 156, 168, 255))
        return out
    screen = with_status_bar(screen, scale * (1 if kind == 'phone' else 0.8))
    sw, sh = screen.size
    bez = round((22 if kind == 'phone' else 30) * scale)
    rad = round((64 if kind == 'phone' else 46) * scale)
    body = Image.new('RGBA', (sw + bez * 2, sh + bez * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(body)
    d.rounded_rectangle((0, 0, body.width - 1, body.height - 1), radius=rad, fill=(18, 22, 32, 255))
    d.rounded_rectangle((3, 3, body.width - 4, body.height - 4), radius=rad - 3, outline=(70, 78, 96, 255), width=max(2, round(2 * scale)))
    body.paste(screen, (bez, bez), rounded_mask(screen.size, max(8, rad - bez)))
    if kind == 'phone':
        cam = round(11 * scale)
        cx, cy = body.width // 2, bez + round(26 * scale)
        d = ImageDraw.Draw(body)
        d.ellipse((cx - cam, cy - cam, cx + cam, cy + cam), fill=(10, 12, 18, 255))
    return body


def with_status_bar(screen, scale):
    """Adds an Android status bar (time, signal, wifi, battery) over the top of the screen."""
    bar_h = round(40 * scale)
    top = screen.crop((0, 0, screen.width, 4)).resize((1, 1)).getpixel((0, 0))
    lum = 0.299 * top[0] + 0.587 * top[1] + 0.114 * top[2]
    ink = (20, 20, 24) if lum > 150 else (255, 255, 255)
    out = Image.new('RGB', (screen.width, screen.height), top)
    out.paste(screen.crop((0, 0, screen.width, screen.height - bar_h)), (0, bar_h))
    d = ImageDraw.Draw(out)
    f = font('semi', round(20 * scale))
    pad = round(30 * scale)
    d.text((pad, (bar_h - f.size) / 2 - round(2 * scale)), '9:41', font=f, fill=ink)
    x = screen.width - pad
    bw, bh = round(24 * scale), round(12 * scale)
    y = (bar_h - bh) // 2
    d.rounded_rectangle((x - bw, y, x, y + bh), radius=round(3 * scale), outline=ink, width=max(1, round(2 * scale)))
    d.rectangle((x - bw + round(3 * scale), y + round(3 * scale), x - round(7 * scale), y + bh - round(3 * scale)), fill=ink)
    x -= bw + round(12 * scale)
    for i in range(4):  # signal bars
        hh = round((4 + i * 3) * scale)
        d.rectangle((x - round((4 - i) * 6 * scale), y + bh - hh, x - round((4 - i) * 6 * scale) + round(4 * scale), y + bh), fill=ink)
    x -= round(36 * scale)
    r = round(11 * scale)
    d.pieslice((x - r, y + bh - r, x + r, y + bh + r), 225, 315, fill=ink)
    return out


def wrap(draw, text, fnt, max_w):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=fnt) <= max_w or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def caption_block(canvas, text, sub, area, max_size, colors):
    x0, y0, x1, y1 = area
    d = ImageDraw.Draw(canvas)
    size = max_size
    while size > 20:
        f = font('bold', size)
        lines = wrap(d, text, f, x1 - x0)
        line_h = round(size * 1.15)
        sub_f = font('reg', round(size * 0.48))
        sub_lines = wrap(d, sub, sub_f, x1 - x0) if sub else []
        total = line_h * len(lines) + (round(size * 0.35) + round(size * 0.62) * len(sub_lines) if sub_lines else 0)
        if len(lines) <= 2 and total <= y1 - y0:
            break
        size -= 4
    y = y0 + (y1 - y0 - total) // 2
    for ln in lines:
        w = d.textlength(ln, font=f)
        d.text(((x0 + x1 - w) / 2, y), ln, font=f, fill=colors['caption'])
        y += line_h
    if sub_lines:
        y += round(size * 0.35)
        for ln in sub_lines:
            w = d.textlength(ln, font=sub_f)
            d.text(((x0 + x1 - w) / 2, y), ln, font=sub_f, fill=colors['sub'])
            y += round(size * 0.62)


def screenshot(job, colors):
    W, H = job['width'], job['height']
    kind = job['device']  # phone | tablet | laptop
    canvas = gradient(W, H, colors['top'], colors['bottom'])
    raw = Image.open(job['raw']).convert('RGB')
    landscape = W > H
    if landscape:
        cap_area = (round(W * 0.06), round(H * 0.05), round(W * 0.94), round(H * 0.2))
        scr_w = round(W * 0.62)
        scr_h = round(scr_w * raw.height / raw.width) if job.get('keepAspect') else round(scr_w * 10 / 16)
        scale = scr_w / 1000
    else:
        cap_area = (round(W * 0.08), round(H * 0.045), round(W * 0.92), round(H * 0.2))
        scr_w = round(W * (0.66 if kind == 'phone' else 0.76))
        aspect = raw.height / raw.width
        scr_h = round(scr_w * aspect)
        max_h = round(H * 0.74)
        if scr_h > max_h:
            scr_h = max_h
        scale = scr_w / (720 if kind == 'phone' else 1000)
    screen = cover(raw, (scr_w, scr_h))
    dev = device(screen, kind, scale)
    dx = (W - dev.width) // 2
    dy = round(H * (0.25 if landscape else 0.225))
    if not landscape and dy + dev.height > H:
        dy = H - dev.height + round(dev.height * 0.06)  # let a tall phone run off the bottom edge
    shadow(canvas, (dx, dy, dx + dev.width, dy + dev.height), round(50 * scale), round(40 * scale), 120, round(24 * scale))
    canvas.paste(dev, (dx, dy), dev)
    caption_block(canvas, job['caption'], job.get('sub', ''), cap_area,
                  round(W * (0.046 if landscape else 0.074)), colors)
    out = job['out']
    canvas.save(out, optimize=True)
    if os.path.getsize(out) > 8 * 1024 * 1024:
        jpg = os.path.splitext(out)[0] + '.jpg'
        canvas.save(jpg, quality=90)
        os.remove(out)
        out = jpg
    return out


def trim_icon(src):
    """Cuts the plain margin around an icon so its own background fills the square."""
    im = Image.open(src).convert('RGBA')
    flat = Image.new('RGB', im.size, (255, 255, 255))
    flat.paste(im, (0, 0), im)
    corner = flat.getpixel((1, 1))
    diff = ImageChops.difference(flat, Image.new('RGB', im.size, corner))
    r, g, b = diff.split()
    strong = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda v: 255 if v > 10 else 0)
    box = strong.getbbox() or (0, 0, im.width, im.height)
    w, h = box[2] - box[0], box[3] - box[1]
    side = max(w, h)
    cx, cy = (box[0] + box[2]) // 2, (box[1] + box[3]) // 2
    sq = (cx - side // 2, cy - side // 2, cx - side // 2 + side, cy - side // 2 + side)
    panel = flat.crop(sq)
    # inset 3% so any rounded corners or edge shading of the panel never shows at the square's edge
    i = round(side * 0.03)
    return panel.crop((i, i, side - i, side - i))


def icon(job):
    panel = trim_icon(job['src'])
    out = panel.resize((512, 512), Image.LANCZOS).convert('RGBA')
    out.save(job['out'], optimize=True)
    bg = panel.getpixel((2, 2))
    big = panel.resize((1024, 1024), Image.LANCZOS)
    big.save(job['panelOut'])
    return '#%02X%02X%02X' % bg


def feature(job, colors):
    W, H = 1024, 500
    canvas = gradient(W, H, colors['top'], colors['bottom'])
    # Safe zone: x 50..974, y 50..450
    panel = Image.open(job['panel']).convert('RGB').resize((188, 188), Image.LANCZOS)
    shadow(canvas, (70, 82, 70 + 188, 82 + 188), 40, 16, 110, 8)
    canvas.paste(panel, (70, 82), rounded_mask(panel.size, 40))
    d = ImageDraw.Draw(canvas)
    name_f = font('bold', 58)
    while d.textlength(job['title'], font=name_f) > 470 and name_f.size > 30:
        name_f = font('bold', name_f.size - 2)
    d.text((70, 296), job['title'], font=name_f, fill=colors['caption'])
    tag_f = font('reg', 26)
    y = 296 + round(name_f.size * 1.2)
    for ln in wrap(d, job['tagline'], tag_f, 470)[:2]:
        d.text((70, y), ln, font=tag_f, fill=colors['sub'])
        y += 34
    raw = Image.open(job['raw']).convert('RGB')
    scr_w = 240
    screen = cover(raw, (scr_w, round(scr_w * 2.05)))
    dev = device(screen, 'phone', scr_w / 720)
    # the phone sits on the right and runs below the bottom edge; its visible part stays in the safe zone
    dx, dy = 974 - dev.width - 40, 70
    shadow(canvas, (dx, dy, dx + dev.width, dy + dev.height), 30, 22, 120, 12)
    canvas.paste(dev, (dx, dy), dev)
    canvas.convert('RGB').save(job['out'], optimize=True)


def main():
    spec = json.load(open(sys.argv[1]))
    theme = hex_rgb(spec.get('themeColor', '#1E40AF'))
    colors = {'top': mix(theme, (255, 255, 255), 0.08), 'bottom': mix(theme, (0, 8, 30), 0.55),
              'caption': (255, 255, 255), 'sub': mix((255, 255, 255), theme, 0.18)}
    result = {'screens': [], 'iconBackground': None}
    for job in spec['jobs']:
        try:
            if job['type'] == 'icon':
                result['iconBackground'] = icon(job)
            elif job['type'] == 'feature':
                feature(job, colors)
            else:
                result['screens'].append(screenshot(job, colors))
        except Exception as e:  # report and keep going; the manifest lists what is missing
            result.setdefault('errors', []).append(f"{job.get('out')}: {e}")
    sheet = spec.get('contactSheet')
    if sheet:
        try:
            contact_sheet([o for o in result['screens']] + [j['out'] for j in spec['jobs'] if j['type'] in ('feature', 'icon')], sheet)
        except Exception as e:
            result.setdefault('errors', []).append(f'contact sheet: {e}')
    print(json.dumps(result))


def contact_sheet(files, out):
    """One small picture of everything made, so a reviewer can check the set at a glance."""
    thumbs = []
    for f in files:
        if os.path.exists(f):
            im = Image.open(f).convert('RGB')
            im.thumbnail((360, 360))
            thumbs.append(im)
    cols = 8
    rows = (len(thumbs) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * 370 + 10, rows * 370 + 10), (240, 240, 240))
    for i, t in enumerate(thumbs):
        sheet.paste(t, (10 + (i % cols) * 370, 10 + (i // cols) * 370))
    sheet.save(out, quality=80)


if __name__ == '__main__':
    main()
