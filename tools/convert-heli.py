#!/usr/bin/env python3
"""Offline: AW101.obj (+ texture) -> assets/heli/heli.json + heli.bin + heli.jpg  (lean format, loaded by src/heli.js).
Usage: python3 tools/convert-heli.py path/to/AW101.obj path/to/AW101.png
Parts: body, main rotor (AW101_propellar), tail rotor (AW101_backrotor). Rotor vertices are re-centred on their pivot so a plain
rotation spins them in place; the pivot is stored in the json."""
import sys, json, struct, array, os
from PIL import Image
obj, png = sys.argv[1], sys.argv[2]
out = os.path.join(os.path.dirname(__file__), '..', 'assets', 'heli')
V, VT, VN, parts, cur = [], [], [], {}, None
for l in open(obj, encoding='latin1'):
    t = l.split()
    if not t: continue
    if t[0] == 'v': V.append(tuple(map(float, t[1:4])))
    elif t[0] == 'vt': VT.append(tuple(map(float, t[1:3])))
    elif t[0] == 'vn': VN.append(tuple(map(float, t[1:4])))
    elif t[0] == 'o': cur = t[1]; parts[cur] = []
    elif t[0] == 'f' and cur:
        parts[cur].append([tuple((int(x) - 1 if x else -1) for x in (c.split('/') + ['', ''])[:3]) for c in t[1:]])
AXIS = {'AW101': ('body', None), 'AW101_propellar': ('main', 'y'), 'AW101_backrotor': ('tail', 'x')}
blob = bytearray(); meta = []
def put(arr):
    global blob
    while len(blob) % 4: blob.append(0)
    off = len(blob); blob += arr.tobytes(); return off
for name, faces in parts.items():
    key, axis = AXIS[name]
    idxs = sorted({c[0] for f in faces for c in f})
    mn = [min(V[i][k] for i in idxs) for k in range(3)]; mx = [max(V[i][k] for i in idxs) for k in range(3)]
    pivot = [(a + b) / 2 for a, b in zip(mn, mx)] if axis else [0, 0, 0]
    verts, remap, pos, nrm, uv, ind = [], {}, array.array('f'), array.array('f'), array.array('f'), []
    def vert(c):
        if c not in remap:
            remap[c] = len(remap); p = V[c[0]]
            pos.extend([p[k] - pivot[k] for k in range(3)])
            nrm.extend(VN[c[2]] if c[2] >= 0 else (0, 1, 0)); uv.extend(VT[c[1]] if c[1] >= 0 else (0, 0))
        return remap[c]
    for f in faces:
        a = [vert(c) for c in f]
        for i in range(1, len(a) - 1): ind += [a[0], a[i], a[i + 1]]
    wide = len(remap) > 65535
    idx = array.array('I' if wide else 'H', ind)
    meta.append(dict(key=key, name=name, pivot=pivot, axis=axis, vertices=len(remap), indices=len(ind), wide=wide,
                     pos=put(pos), nrm=put(nrm), uv=put(uv), idx=put(idx), min=mn, max=mx))
os.makedirs(out, exist_ok=True)
open(os.path.join(out, 'heli.bin'), 'wb').write(blob)
json.dump({'parts': meta}, open(os.path.join(out, 'heli.json'), 'w'), separators=(',', ':'))
Image.open(png).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, 'heli.jpg'), quality=86, optimize=True)
print({m['key']: (m['vertices'], m['indices'] // 3, m['pivot']) for m in meta}, len(blob), 'bytes bin')
