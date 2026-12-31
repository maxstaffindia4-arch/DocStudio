import numpy as np
from PIL import Image, ImageFilter

SRC = 'app/build/bg.jpg'
DST = 'app/build/bg.jpg'

# measured text boxes (x0, y0, x1, y1) on the 3000x2400 artwork
BOXES = [
    (426, 1742, 1338, 1795),   # name 1 "(Abdur Razzak Chowdhury)"
    (2035, 1742, 2434, 1795),  # name 2 "(Dipto Dhar)"
    (560, 1853, 1171, 1908),   # title 1 "General Manager"
    (2030, 1853, 2465, 1908),  # title 2 "HR Manager"
]
PAD = 14          # padding around each box
DILATE = 7        # px, covers anti-aliased edges
BLUR_R = 30       # inpaint smoothing radius

im = Image.open(SRC).convert('RGB')
a = np.asarray(im).astype(np.float32)
gray = np.asarray(im.convert('L')).astype(np.float32)
H, W = gray.shape

# region of interest mask (boxes + pad)
roi = np.zeros((H, W), bool)
for (x0, y0, x1, y1) in BOXES:
    roi[max(0, y0 - PAD):min(H, y1 + PAD), max(0, x0 - PAD):min(W, x1 + PAD)] = True

rgb = a
neutral = (rgb.max(2) - rgb.min(2)) < 30
core = (gray < 110) & neutral & roi

# dilate core to swallow anti-aliased edges, then keep only neutral-ish pixels
core_img = Image.fromarray((core * 255).astype(np.uint8))
dil = np.asarray(core_img.filter(ImageFilter.MaxFilter(2 * DILATE + 1))) > 0
textmask = dil & neutral & (gray < 210) & roi

# also remove faint neutral haze right around text
textmask_img = Image.fromarray((textmask * 255).astype(np.uint8))
textmask = (np.asarray(textmask_img.filter(ImageFilter.MaxFilter(5))) > 0) & roi

print('text pixels:', int(textmask.sum()))

# normalized-convolution inpaint: fill masked px with blur of unmasked px
keep = (~textmask).astype(np.float32)

def box_blur(x, r):
    # x: (H,W,C); separable box blur via cumsum, clamped edges
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 2:
        x = x[..., None]
    out = x
    for axis in (0, 1):
        n = out.shape[axis]
        c = np.concatenate(
            [np.zeros_like(np.take(out, [0], axis=axis)),
             np.cumsum(out, axis=axis)],
            axis=axis)
        idx = np.arange(n)
        hi = np.minimum(idx + r + 1, n)
        lo = np.maximum(idx - r, 0)
        num = np.take(c, hi, axis=axis) - np.take(c, lo, axis=axis)
        den = (hi - lo).astype(np.float64)
        shape = [1] * out.ndim
        shape[axis] = n
        out = num / den.reshape(shape)
    return out[..., 0] if x.ndim == 2 else out

# do it per-channel + weight, separable
num = box_blur(a * keep[..., None], BLUR_R)
den = box_blur(np.repeat(keep[..., None], 3, axis=2), BLUR_R)
est = num / np.maximum(den, 1e-6)

out = a * (~textmask[..., None]) + est * textmask[..., None]
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(DST, quality=95)
print('saved', DST)

# report residual dark fraction inside original text boxes
res = np.asarray(Image.open(DST).convert('L'))
for i, (x0, y0, x1, y1) in enumerate(BOXES):
    reg = res[y0:y1, x0:x1]
    print(f'box{i}: dark<110 frac {round((reg < 110).mean(), 4)}  mean {reg.mean():.0f}')
