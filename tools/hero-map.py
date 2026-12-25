"""Draws the invented city behind the StayNear hero, seen at an angle like a 3D map.
Run from the repo root:  python tools/hero-map.py
Writes demo-site/images/hero-map.svg and prints the route, places and turns that index.html and motion.js use.
No real place or map data: a street grid is bent, a river cut through it, and the blocks filled with houses."""
import json, math, random

W, H = 2000, 1200
WEST, EAST = 900, 900   # extra city drawn past each side: it runs on behind the headline and out to wide screens
R = random.Random(7)

# ---------- Camera: ground (x east, y north) and height z, to the 2000 x 1200 picture
DIST, PITCH, CENTRE = 1300, math.radians(40), (1000, 940)
SIN, COS = math.sin(PITCH), math.cos(PITCH)
def scale(y): return DIST / (DIST + y * COS)
def view(x, y, z=0):
    s = DIST / (DIST + y * COS - z * SIN)
    return CENTRE[0] + x * s, CENTRE[1] - (y * SIN + z * COS) * s

# ---------- Street grid (u, v), bent and turned a little
TURN = math.radians(5)
US = [-580, -400, -215, -35, 125, 262, 425, 585]
while US[0] > -3200: US.insert(0, US[0] - R.uniform(135, 185))
while US[-1] < 2300: US.append(US[-1] + R.uniform(135, 185))
VS = [-120, 13, 146]
while VS[0] > -520: VS.insert(0, VS[0] - R.uniform(120, 140))
while VS[-1] < 1750: VS.append(VS[-1] + R.uniform(120, 150))
C0, R0 = US.index(-35), VS.index(-120)       # the river's column, the first street of the walk
BRIDGES = {r for r in range(len(VS)) if (r - R0) in (-2, 1, 4, 7, 10)}
MAIN_V, MAIN_U = {R0 + 1, R0 + 6}, {US.index(585), US.index(-580) - 1}
CAMPUS = {(US.index(425), R0 + 2), (US.index(585), R0 + 2)}

def ground(u, v):
    u += 34 * math.sin(v / 210 + .4) + 14 * math.sin(v / 95)
    v += 26 * math.sin(u / 330) + 10 * math.sin(u / 120 + v / 260)
    return u * math.cos(TURN) - v * math.sin(TURN), u * math.sin(TURN) + v * math.cos(TURN)

pt = lambda p: f"{p[0]:.0f} {p[1]:.0f}"
fine = lambda p: f"{p[0]:.1f} {p[1]:.1f}"
def closed(points):
    """Whole pixels, each point relative to the last, to keep the file small."""
    p = [(round(x), round(y)) for x, y in points]
    return f"M{p[0][0]} {p[0][1]}l" + " ".join(f"{b[0]-a[0]} {b[1]-a[1]}" for a, b in zip(p, p[1:])).replace(" -", "-") + "z"
def pane(p):
    t = lambda v: f"{v:.1f}".replace("-0.", "-.").replace(".0", "") if abs(v) >= .05 else "0"
    return f"M{fine(p[0])}l" + " ".join(f"{t(b[0]-a[0])} {t(b[1]-a[1])}" for a, b in zip(p, p[1:])).replace(" -", "-") + "z"
def steps(a, b, n): return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]
def seen(points, m=60): return any(-WEST - m < x < W + EAST + m and 410 < y < H + 90 for x, y in points)

def pad(u0, v0, u1, v1, r=9):
    """A city block with rounded corners."""
    c = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    out = ""
    for k in range(4):
        a, b, n = c[k], c[(k + 1) % 4], c[(k + 2) % 4]
        L = math.dist(a, b); M = math.dist(b, n)
        toward = lambda p, q, d, l: (p[0] + (q[0] - p[0]) * d / l, p[1] + (q[1] - p[1]) * d / l)
        line = [view(*ground(*p)) for p in steps(toward(a, b, r, L), toward(b, a, r, L), 3)]
        out += ("M" if not k else "L") + "L".join(pt(p) for p in line) + f"Q{pt(view(*ground(*b)))} {pt(view(*ground(*toward(b, n, r, M))))}"
    return out + "Z"

def ribbon(points, half):
    """A road or path of real width, so it narrows with distance."""
    g = [ground(*p) for p in points]; left, right = [], []
    for i, p in enumerate(g):
        a, b = g[max(0, i - 1)], g[min(len(g) - 1, i + 1)]
        d = math.dist(a, b) or 1; nx, ny = -(b[1] - a[1]) / d * half, (b[0] - a[0]) / d * half
        left.append(view(p[0] + nx, p[1] + ny)); right.append(view(p[0] - nx, p[1] - ny))
    return closed(left + right[::-1])

# ---------- Everything that stands up is painted far to near, in thin slices of depth
items, shadows = [], []
LAYERS = ["wall-side", "wall", "window", "roof-shade", "roof", "rose-shade", "rose", "sand-shade", "sand", "mark-side", "mark", "mark-roof-shade", "mark-roof", "tree", "tree-light"]
def add(y, tone, path): items.append((int((1800 - y) / 20), LAYERS.index(tone), path))

def hull(ps):
    ps = sorted(set(ps)); cross = lambda o, a, b: (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]); out = []
    for seq in (ps, ps[::-1]):
        h = []
        for p in seq:
            while len(h) > 1 and cross(h[-2], h[-1], p) <= 0: h.pop()
            h.append(p)
        out += h[:-1]
    return out

def building(corners, h, roof="roof", gable=0, walls=("wall", "wall-side"), windows=True):
    """corners: footprint on the ground, counter-clockwise from the south-west."""
    if not seen([view(*p) for p in corners]): return
    y = sum(p[1] for p in corners) / 4
    shadows.append(closed([view(*p) for p in hull(corners + [(a + h * .75, b + h * .28) for a, b in corners])]))
    top = lambda p, z=h: view(p[0], p[1], z)
    a, b, c, d = corners
    ends = {}
    if gable:                                 # ridge along the longer side
        if math.dist(a, b) >= math.dist(b, c): ends = {1: ((b[0]+c[0])/2, (b[1]+c[1])/2), 3: ((d[0]+a[0])/2, (d[1]+a[1])/2)}
        else: ends = {0: ((a[0]+b[0])/2, (a[1]+b[1])/2), 2: ((c[0]+d[0])/2, (c[1]+d[1])/2)}
    for k in range(4):
        p, q = corners[k], corners[(k + 1) % 4]
        nx, ny = q[1] - p[1], -(q[0] - p[0]); m = ((p[0]+q[0])/2, (p[1]+q[1])/2)
        if nx * -m[0] + ny * (-DIST * COS - m[1]) <= 0: continue
        face = [view(*p), view(*q), top(q)] + ([top(ends[k], h + gable)] if k in ends else []) + [top(p)]
        south = k == 0
        add(y, walls[0] if south or nx < 0 else walls[1], closed(face))
        if windows and south and y < 480 and 0 < view(*a)[0] < W and R.random() < .75:
            n = max(2, int(math.dist(p, q) / 11))
            for floor in range(max(1, int(h / 13))):
                for i in range(n):
                    if R.random() < .35: continue
                    t0, t1 = (i + .3) / n, (i + .68) / n; z0 = 4 + floor * 12
                    if z0 + 6 > h: continue
                    e = lambda t, z: view(p[0] + (q[0]-p[0])*t, p[1] + (q[1]-p[1])*t, z)
                    add(y, "window", pane([e(*v) for v in ((t0, z0), (t1, z0), (t1, z0 + 6), (t0, z0 + 6))]))
    if not gable: add(y, roof, closed([top(p) for p in corners])); return
    (k1, r1), (k2, r2) = sorted(ends.items()); t1, t2 = top(r1, h + gable), top(r2, h + gable)
    if k1 == 1: add(y, roof + "-shade", closed([top(c), top(d), t2, t1])); add(y, roof, closed([top(a), top(b), t1, t2]))
    else: add(y, roof, closed([top(d), top(a), t1, t2])); add(y, roof + "-shade", closed([top(b), top(c), t2, t1]))

def footprint(u0, v0, u1, v1): return [ground(*p) for p in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]

def tree(u, v, r=None):
    x, y = ground(u, v); r = r or R.uniform(6.5, 10)
    px, py = view(x, y); s = scale(y); r *= s
    if not (-WEST < px < W + EAST and 450 < py < H + 40): return
    circle = lambda cx, cy, a, b: f"M{cx-a:.0f} {cy:.0f}a{a:.1f} {b:.1f} 0 1 1 {2*a:.1f} 0a{a:.1f} {b:.1f} 0 1 1 {-2*a:.1f} 0Z"
    shadows.append(circle(px + r * .7, py, r * 1.05, r * .55))
    add(y, "tree", circle(px, py - r * 1.05, r, r * 1.08)); add(y, "tree-light", circle(px - r * .26, py - r * 1.38, r * .56, r * .56))

lots, parks, paths, bridges, water_marks = [], [], [], [], []
PARKS = {(US.index(-215), R0 + 2), (US.index(-215) - 1, R0 + 2), (US.index(125), R0), (US.index(425) + 2, R0 + 1), (US.index(-400) - 3, R0 + 1), (US.index(125) + 1, R0 + 5), (US.index(-400) - 2, R0 + 5), (US.index(425) + 3, R0 - 1), (US.index(-400), R0 + 6), (US.index(125) + 5, R0 + 4)}
ROUTE_ROWS = {(c, r) for r, c0, c1 in ((R0, -580, 585),) for c in range(US.index(c0), US.index(c1))}
for r in range(len(VS) - 1):
    for c in range(len(US) - 1):
        if c == C0: continue
        g = lambda k, main: 18 if k in main else 11.5
        u0, u1, v0, v1 = US[c] + g(c, MAIN_U), US[c + 1] - g(c + 1, MAIN_U), VS[r] + g(r, MAIN_V), VS[r + 1] - g(r + 1, MAIN_V)
        if c + 1 == C0 : u1 -= 6
        if not seen([view(*ground(*p)) for p in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]): continue
        if (c, r) in CAMPUS: continue
        if (c, r) in PARKS:
            parks.append(pad(u0, v0, u1, v1, 16))
            paths.append(ribbon([(u0 + (u1-u0)*t, v0 + (v1-v0)*(.5 + .32*math.sin(t*5+c))) for t in [i/10 for i in range(11)]], 3))
            for _ in range(15): tree(R.uniform(u0 + 10, u1 - 10), R.uniform(v0 + 8, v1 - 10))
            continue
        lots.append(pad(u0, v0, u1, v1))
        far = view(*ground(u0, v0))[1] < 640
        u, home = u0 + 5, (c == US.index(-580) - 1 and r == R0 + 1)
        while u < u1 - 18:
            w = min(R.uniform(48, 74) if far else R.uniform(27, 46), u1 - 5 - u)
            if u1 - 5 - u - w < 20: w = u1 - 5 - u
            deep = (v1 - v0) * R.uniform(.34, .42)
            for back in (True, False):
                if home and not back and u + w > u1 - 30: continue
                if R.random() < .1:
                    tree(u + w / 2, v1 - 14 if back else v0 + 14); continue
                low = back and (c, r) in ROUTE_ROWS
                h = R.uniform(9, 13) if low else R.choice([13, 16, 19, 22, 26, 26, 38]) * R.uniform(.9, 1.1)
                f = footprint(u, v1 - 5 - deep, u + w - 3, v1 - 5) if back else footprint(u, v0 + 5, u + w - 3, v0 + 5 + deep)
                tone = R.choices(["roof", "sand", "rose"], [58, 24, 18])[0]
                building(f, h, tone, gable=0 if (h > 28 or R.random() < .3) else R.uniform(7, 11))
            if not far and R.random() < .55: tree(u + w / 2, (v0 + v1) / 2, R.uniform(5, 7.5))
            u += w

# River: its banks follow the bent grid; bridges and trees along the quays
bank0, bank1 = US[C0] + 14, US[C0 + 1] - 14
vv = [VS[0] - 40 + i * (VS[-1] - VS[0]) / 60 for i in range(61)]
river = closed([view(*ground(bank0, v)) for v in vv] + [view(*ground(bank1, v)) for v in vv[::-1]])
quay = closed([view(*ground(bank0 - 5, v)) for v in vv] + [view(*ground(bank1 + 5, v)) for v in vv[::-1]])
for v in vv[:36]:
    for k in range(2):
        u, w = R.uniform(bank0 + 12, bank1 - 34), R.uniform(10, 24)
        water_marks.append(ribbon([(u, v + k * 13), (u + w, v + k * 13)], .8))
for r in sorted(BRIDGES):
    half = 15 if r in MAIN_V else 10
    line = steps((bank0 - 12, VS[r]), (bank1 + 12, VS[r]), 6)
    low = [(u, v - 7) for u, v in line]
    bridges.append((ribbon(low, half), ribbon(line, half + 2.5), ribbon(line, half)))
for v in range(int(VS[0]), 900, 34):
    if min(abs(v - VS[r]) for r in BRIDGES) < 24: continue
    tree(bank0 - 9, v, 6.5); tree(bank1 + 9, v + 8, 6.5)
main_roads = [ribbon(steps((US[0], VS[r]), (US[C0] + 2, VS[r]), 40), 13) + ribbon(steps((US[C0 + 1] - 2, VS[r]), (US[-1], VS[r]), 40), 13) for r in sorted(MAIN_V)]
for c in sorted(MAIN_U):
    a = VS[0] - 60
    if c == US.index(585): main_roads += [ribbon(steps((US[c], a), (US[c], VS[R0 + 2]), 20), 13), ribbon(steps((US[c], VS[R0 + 3]), (US[c], VS[-1]), 24), 13)]
    else: main_roads.append(ribbon(steps((US[c], a), (US[c], VS[-1]), 40), 13))
    for v in range(int(VS[0]), 700, 30):
        if min(abs(v - k) for k in VS) > 22 and not (c == US.index(585) and VS[R0+2] - 20 < v < VS[R0+3] + 20): tree(US[c] - 21, v, 5.5); tree(US[c] + 21, v + 6, 5.5)

# ---------- Landmarks
MARK = ("mark", "mark-side")
c0 = US.index(425); u0, u1, v0, v1 = US[c0] + 11.5, US[c0 + 2] - 11.5, VS[R0 + 2] + 11.5, VS[R0 + 3] - 11.5
parks.append(pad(u0, v0, u1, v1, 16)); mu = US[c0 + 1]
paths.append(ribbon([(mu, v0), (mu, v1 - 50)], 6)); paths.append(ribbon([(u0 + 10, v0 + 26), (u1 - 10, v0 + 26)], 3.5))
building(footprint(mu - 118, v1 - 52, mu - 34, v1 - 14), 30, "mark-roof", 0, MARK)
building(footprint(mu + 34, v1 - 52, mu + 118, v1 - 14), 30, "mark-roof", 0, MARK)
building(footprint(mu - 36, v1 - 62, mu + 36, v1 - 8), 42, "mark-roof", 0, MARK)
hx, hy = ground(mu, v1 - 35); s = scale(hy); bx, by = view(hx, hy, 42); r = 25 * s
add(hy - 34, "mark", f"M{bx-r:.1f} {by:.1f}v{-11*s:.1f}h{2*r:.1f}v{11*s:.1f}A{r:.1f} {r*.42:.1f} 0 0 1 {bx-r:.1f} {by:.1f}Z")
add(hy - 34, "mark-roof", f"M{bx-r-2:.1f} {by-11*s:.1f}A{r+2:.1f} {r*1.02:.1f} 0 0 1 {bx+r+2:.1f} {by-11*s:.1f}A{r+2:.1f} {r*.42:.1f} 0 0 1 {bx-r-2:.1f} {by-11*s:.1f}ZM{bx-3.5:.1f} {by-11*s-r:.1f}v-9l3.5-9l3.5 9v9Z")
for k in (-104, -84, -64, 64, 84, 104): tree(mu + k, v0 + 13, 7.5)
for k in (-22, 22): tree(mu + k, v0 + 40, 7); tree(mu + k, v0 + 12, 7)
hu, hv = US.index(-580), VS[R0 + 1]
building(footprint(US[hu] - 60, hv + 24, US[hu] - 24, hv + 57), 21, "mark-roof", 15, MARK)

# ---------- Route: along the bent streets, with rounded corners
U = lambda k: US[US.index(k)]
nodes = [(U(-580), VS[R0+1]), (U(585), VS[R0+1]), (U(585), VS[R0+2])]
raw, turn_at = [], []
for k in range(len(nodes) - 1):
    seg = [view(*ground(*p)) for p in steps(nodes[k], nodes[k + 1], 48)]
    if k: turn_at.append(len(raw) - 1)
    raw += seg[1:] if k else seg
cum = [0]
for a, b in zip(raw, raw[1:]): cum.append(cum[-1] + math.dist(a, b))
def along(d):
    k = max(0, min(len(raw) - 2, next((n for n, v in enumerate(cum) if v > d), len(cum)) - 1)); t = (d - cum[k]) / (cum[k + 1] - cum[k])
    return raw[k][0] + (raw[k+1][0] - raw[k][0]) * t, raw[k][1] + (raw[k+1][1] - raw[k][1]) * t
route, last = "M" + fine(raw[0]), 0
for t in turn_at + [None]:
    stop = cum[t] - 15 if t else cum[-1]
    route += "".join("L" + fine(along(last + (stop - last) * n / 10)) for n in range(1, 11))
    if t: route += f"Q{fine(raw[t])} {fine(along(cum[t] + 15))}"; last = cum[t] + 15

paint = lambda tone, d, more="": f'<path style="fill:var(--map-{tone}){more}" d="{d}"/>'
standing, group = [], None
for key, _, d in sorted(items, key=lambda i: (i[0], i[1])):
    tone = LAYERS[_]
    if group and group[0] == tone and (group[1] == key): group[2].append(d)
    else:
        if group: standing.append(paint(group[0], "".join(group[2])))
        group = [tone, key, [d]]
standing.append(paint(group[0], "".join(group[2])))
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}">
<!-- Generated by tools/hero-map.py. An invented city; colours come from css/palette.css through the page. -->
<g id="map">
{paint("street", f"M{-WEST}-200H{W+EAST}V{H+300}H{-WEST}Z")}
{paint("main", "".join(main_roads))}
{paint("lot", "".join(lots))}
{paint("park", "".join(parks))}
{paint("path", "".join(paths))}
{paint("quay", quay)}{paint("water", river)}{paint("water-light", "".join(water_marks))}
{"".join(paint("water-deep", a) + paint("wall-side", b) + paint("main", c) for a, b, c in bridges)}
{paint("shadow", "".join(shadows))}
{"".join(standing)}
</g>
</svg>
'''
open("demo-site/images/hero-map.svg", "w", encoding="utf-8", newline="\n").write(svg)
over = next(i for i, p in enumerate(raw) if p[0] > view(*ground(bank1, VS[R0 + 1]))[0])     # the far side of the bridge
share = lambda p: (round(p[0] / W * 100, 2), round(p[1] / H * 100, 2))
house = view(*ground(US[hu] - 42, hv + 40), 36)
campus = (bx, by - 11 * s - r - 18)      # the tip of the dome
print(json.dumps({"bytes": len(svg), "paths": svg.count("<path"), "start": raw[0], "end": raw[-1], "startPct": share(raw[0]), "endPct": share(raw[-1]), "house": share(house), "campus": share(campus), "turns": [round(cum[t] / cum[-1], 3) for t in [over] + turn_at], "route": route}))
