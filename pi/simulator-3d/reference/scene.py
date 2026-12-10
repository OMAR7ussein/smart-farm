#!/usr/bin/env python3
"""Smart Farm maquette – single source of truth for every part, size and position.

Units: millimetres (real maquette size).
Axes : X → right, Y → back (away from the front/name-plate edge), Z → up.
Origin: front-left corner of the raised deck, on the top face of the base board? NO –
        origin is the front-left corner of the DECK footprint at floor level (Z = 0 = underside of base board).
The base board (1100 × 1100) extends 50 mm past the deck on every side.
"""
import json, math

SCALE = 50                       # landscape scale 1:50
OBJ = []                         # every object
DIMS = []                         # dimension annotations
ZONES = []


def real(mm):                    # model mm -> real metres at 1:50
    return mm * SCALE / 1000


def box(id, name, layer, col, x0, y0, z0, x1, y1, z1, note='', ar='', opacity=1.0, part=True):
    OBJ.append(dict(id=id, kind='box', name=name, ar=ar, layer=layer, color=col, opacity=opacity,
                    x0=x0, y0=y0, z0=z0, x1=x1, y1=y1, z1=z1, note=note, part=part))


def cyl(id, name, layer, col, cx, cy, z0, h, r, note='', ar='', axis='z', opacity=1.0, part=True, r2=None, seg=24):
    OBJ.append(dict(id=id, kind='cyl', name=name, ar=ar, layer=layer, color=col, opacity=opacity,
                    cx=cx, cy=cy, z0=z0, h=h, r=r, r2=(r if r2 is None else r2), axis=axis, note=note,
                    part=part, seg=seg))


def sph(id, name, layer, col, cx, cy, cz, r, note='', ar='', sy=1.0):
    OBJ.append(dict(id=id, kind='sph', name=name, ar=ar, layer=layer, color=col, cx=cx, cy=cy, cz=cz,
                    r=r, sy=sy, note=note, part=True))


def tube(id, name, layer, col, pts, r, note='', ar=''):
    OBJ.append(dict(id=id, kind='tube', name=name, ar=ar, layer=layer, color=col, pts=pts, r=r, note=note, part=True))


def dim(group, p1, p2, text, off=(0, 0, 0)):
    DIMS.append(dict(group=group, p1=p1, p2=p2, text=text, off=off))


# ----------------------------------------------------------------- colours
C = dict(base='#2b2b2b', frame='#c8a46e', deck='#d9b98a', grass='#5aa84a', grass2='#4c9a3e', gravel='#cfc8bb',
         soil='#5a3d2b', bed='#7a4b2a', tray='#2f6f9f', concrete='#a7a9ac', fence='#b9c2c7', mesh='#9aa5ab',
         trunk='#6d4c32', crown='#3f8f3a', crown2='#2f7a32', shed='#9c8f7a', roof='#6b5b4b',
         lamp='#d8d8d8', bulb='#ffd36b', water='#4fb3ff', hose='#d6eef9', pump='#2d2d2d', flow='#1b1b1b',
         valve='#e9e9e9', coil='#202020', boxwall='#1f2328', acrylic='#bfe6ff', pi='#1d7a3c',
         ads='#5b2a86', relay='#14345f', relayblk='#1e88e5', bb='#f4efe2', psu='#1a1a1a', fuse='#c8a26a',
         splitter='#111111', sensor='#151515', duct='#f4f4f4', plate='#e6e6e6',
         w_sensor='#8a8f94', w_12='#f57c00', w_gnd='#222222', w_flow='#9ccc00', w_us='#546e7a', w_mains='#f2f2f2',
         plant='#77c043', plant2='#4f9e2f')

# ----------------------------------------------------------------- vertical stack (Z)
Z_BASE0, Z_BASE1 = 0, 18          # base board 18 mm MDF
VOID = 60                          # cable void height (battens)
Z_DECK0 = Z_BASE1 + VOID           # 78
Z_DECK1 = Z_DECK0 + 12             # 90  deck = 12 mm plywood
G = Z_DECK1                        # ground level of the farm (top of deck)
GRASS = 2                          # grass mat thickness
GR = G + GRASS                     # 92

DECK = 1000
BASE = 1100
BM = (BASE - DECK) / 2             # 50 mm margin

# ----------------------------------------------------------------- base + frame
box('base', f'Base board {BASE}×{BASE}×18 MDF', 'base', C['base'], -BM, -BM, Z_BASE0, DECK + BM, DECK + BM, Z_BASE1,
    f'Bottom board. Everything sits on it. {BM:.0f} mm margin around the deck (black border + name plate).',
    f'القاعدة السفلية {BASE}×{BASE} مم MDF 18 مم')
# perimeter frame of the deck (battens 18 wide, 60 high)
T = 18
NOTCH_X0 = 882
box('frame_f', 'Deck frame – front', 'base', C['frame'], 0, 0, Z_BASE1, DECK, T, Z_DECK0, f'Batten {DECK}×18×60', 'برواز أمامي')
box('frame_b', 'Deck frame – back', 'base', C['frame'], 0, DECK - T, Z_BASE1, DECK, DECK, Z_DECK0, f'Batten {DECK}×18×60 — has a 60×40 notch at X {NOTCH_X0}–{NOTCH_X0+60} for the mains cords', 'برواز خلفي')
box('frame_l', 'Deck frame – left', 'base', C['frame'], 0, T, Z_BASE1, T, DECK - T, Z_DECK0, f'Batten {DECK-36}×18×60', 'برواز شمال')
box('frame_r', 'Deck frame – right', 'base', C['frame'], DECK - T, T, Z_BASE1, DECK, DECK - T, Z_DECK0, f'Batten {DECK-36}×18×60', 'برواز يمين')
# joists – under paths only (never under a tray), Y-direction
JOIST_X = [48, 283, 518, 753]
for i, jx in enumerate(JOIST_X):
    box(f'joist{i+1}', f'Joist J{i+1} (under path)', 'base', C['frame'], jx - 9, T, Z_BASE1, jx + 9, DECK - T, Z_DECK0,
        'Batten 18×60 under a gravel path. 30×30 notches where the cable ducts cross (Y≈488, Y≈803, Y≈886).', 'عارضة تحت الممر')

# ----------------------------------------------------------------- layout (X,Y on deck)
FENCE_IN = 25                    # fence line distance from deck edge
PATH = 30                        # 30 mm = 1.5 m real
PLOT_W, PLOT_D = 205, 280        # outer bed frame ≈ 10 m × 14 m real
PX = [63, 298, 533]              # bed left edges (3 columns)
ROW_FRONT_Y, ROW_BACK_Y = 191, 506
PLOTS = []                       # (n, x0, y0)
# numbering: back row (next to the valves) 1-3, front row 4-6, left → right
for c in range(3):
    PLOTS.append((c + 1, PX[c], ROW_BACK_Y))
for c in range(3):
    PLOTS.append((c + 4, PX[c], ROW_FRONT_Y))

BOX_X0, BOX_X1, BOX_Y0, BOX_Y1 = 785, 973, 254, 792      # control box outer
BOX_H = 85
TRAY_W, TRAY_D, TRAY_H = 175, 250, 90
UT_X0, UT_X1, UT_Y0, UT_Y1 = 31, 973, 831, 977          # utility pad

# ---- deck plate (drawn as one slab; tray holes listed in the cut list)
box('deck', f'Deck plate {DECK}×{DECK}×12 plywood', 'deck', C['deck'], 0, 0, Z_DECK0, DECK, DECK, Z_DECK1,
    f'Top plate on the frame. Cut-outs: 6 × {TRAY_W+4}×{TRAY_D+4} for trays; Ø12 holes for cables (see under-deck plan).',
    f'اللوح العلوي {DECK}×{DECK} خشب أبلكاش 12 مم')

# ---- grass mat: one big piece, gravel & pads drawn on top
box('grass', 'Grass mat (artificial, 2 mm)', 'deck', C['grass'], 0, 0, G, DECK, DECK, GR,
    f'Artificial grass sheet {DECK}×{DECK} glued on the deck; cut the tray openings.', 'نجيلة صناعي')

# gravel paths around the plot grid
GRAVEL_H = 3
def gravel(id, x0, y0, x1, y1, note=''):
    box(id, f'Gravel path {id[-2:]}', 'deck', C['gravel'], x0, y0, GR, x1, y1, GR + GRAVEL_H,
        note or f'Fine gravel / sand on glue, {x1-x0:.0f}×{y1-y0:.0f} mm = {real(x1-x0):.1f}×{real(y1-y0):.1f} m real', 'ممر زلط')
# vertical (Y) paths between/around columns
for i, x in enumerate([33, 268, 503, 738]):
    gravel(f'path_v{i+1}', x, 161, x + PATH, 816)
# horizontal (X) paths
gravel('path_h1', 33, 161, 768, 191)          # front
gravel('path_h2', 33, 471, 768, 506)          # middle (35 wide, carries duct below)
gravel('path_h3', 33, 786, 768, 816)          # back
# entrance path from gate
gravel('path_gate', 381, 25, 419, 161, 'Entrance path from the gate, 38 mm ≈ 2 m real')

# utility pad (concrete)
box('pad', 'Utility pad (concrete look)', 'deck', C['concrete'], UT_X0, UT_Y0, GR, UT_X1, UT_Y1, GR + 3,
    f'Grey card / painted MDF {UT_X1-UT_X0}×{UT_Y1-UT_Y0} mm. Tank, pump, flow meter and valve manifold sit here.',
    'بلاطة الخدمات')

# ----------------------------------------------------------------- plots (trays + bed frames)
GRAVEL_TOP = Z_BASE1 + 18        # 36: 15 mm drainage gravel on the tray floor
SOIL_TOP = Z_BASE1 + 85          # 103: 67 mm soil, 5 mm below the tray rim
for n, x0, y0 in PLOTS:
    tx0 = x0 + (PLOT_W - TRAY_W) / 2
    ty0 = y0 + (PLOT_D - TRAY_D) / 2
    box(f'tray{n}', f'Plot {n} – waterproof tray', 'plots', C['tray'], tx0, ty0, Z_BASE1, tx0 + TRAY_W, ty0 + TRAY_D,
        Z_BASE1 + TRAY_H, f'Plastic tray {TRAY_W}×{TRAY_D}×90 (inside ≈ {TRAY_W-10}×{TRAY_D-10}×85). Drops through the deck and rests on the base. Holds real soil + water.',
        f'صينية بلاستيك مقفولة للأرض {n}', opacity=0.35)
    box(f'tgravel{n}', f'Plot {n} – drainage gravel', 'plots', '#a9a39a', tx0 + 3, ty0 + 3, Z_BASE1 + 3, tx0 + TRAY_W - 3, ty0 + TRAY_D - 3,
        GRAVEL_TOP, '15 mm pea gravel on the tray floor (+ a piece of mesh/fabric on top). Extra water drains here instead of pooling on the soil.', f'طبقة زلط {n}')
    box(f'soil{n}', f'Plot {n} – soil', 'plots', C['soil'], tx0 + 3, ty0 + 3, GRAVEL_TOP, tx0 + TRAY_W - 3, ty0 + TRAY_D - 3,
        SOIL_TOP, 'Potting soil 67 mm deep over the gravel, 5 mm below the rim.', f'تربة {n}')
    # bed frame (4 timber strips 15 wide, top at G+22)
    fz0, fz1 = G, G + 22
    box(f'bed{n}_f', f'Plot {n} – bed frame front', 'plots', C['bed'], x0, y0, fz0, x0 + PLOT_W, y0 + 15, fz1, f'Timber strip {PLOT_W}×15×22', 'برواز الحوض')
    box(f'bed{n}_b', f'Plot {n} – bed frame back', 'plots', C['bed'], x0, y0 + PLOT_D - 15, fz0, x0 + PLOT_W, y0 + PLOT_D, fz1, f'Timber strip {PLOT_W}×15×22', 'برواز الحوض')
    box(f'bed{n}_l', f'Plot {n} – bed frame left', 'plots', C['bed'], x0, y0 + 15, fz0, x0 + 15, y0 + PLOT_D - 15, fz1, f'Timber strip {PLOT_D-30}×15×22', 'برواز الحوض')
    box(f'bed{n}_r', f'Plot {n} – bed frame right', 'plots', C['bed'], x0 + PLOT_W - 15, y0 + 15, fz0, x0 + PLOT_W, y0 + PLOT_D - 15, fz1, f'Timber strip {PLOT_D-30}×15×22', 'برواز الحوض')
    # plants: 4 rows × 5
    k = 0
    for r in range(4):
        for c in range(5):
            px = tx0 + 22 + c * 33
            py = ty0 + 30 + r * 63
            k += 1
            OBJ.append(dict(id=f'plant{n}_{k}', kind='plant', name=f'Plot {n} plant', ar='زرعة', layer='plants',
                            color=C['plant'] if (r + c) % 2 else C['plant2'], cx=px, cy=py, z0=SOIL_TOP, h=28,
                            note='Model plant ≈ 28 mm (1.4 m real) – or real seedlings', part=True))
    # soil-moisture sensor (capacitive v1.2: 98 × 23 × 1.6, insert 65 mm)
    sx, sy = tx0 + (50 if n == 6 else 125), ty0 + TRAY_D - 40
    sz0 = SOIL_TOP - 60
    box(f'sensor{n}', f'Soil sensor S{n} (capacitive v1.2)', 'electronics', C['sensor'], sx - 11.5, sy - 1, sz0, sx + 11.5, sy + 1, sz0 + 98,
        'Real size 98×23×1.6 mm. Inserted 60 mm (tip 7 mm above the gravel); 38 mm stays above soil. Coat the top electronics with nail-polish / heat-shrink.',
        f'حساس رطوبة التربة S{n}')
    box(f'sensorjst{n}', f'Sensor S{n} JST connector', 'electronics', '#f3f3f3', sx - 5, sy - 3, sz0 + 98, sx + 5, sy + 3, sz0 + 104, 'JST-PH 3-pin', 'كونكتور')
    # sensor cable: up, over the back rim, down a Ø12 hole behind the bed into the void
    hole_y = y0 + PLOT_D + 12
    PLOT_HOLES = OBJ  # noqa
    tube(f'scab{n}_top', f'Sensor S{n} cable (visible part)', 'wires', C['w_sensor'],
         [[sx, sy, sz0 + 104], [sx, sy, G + 30], [sx, y0 + PLOT_D - 7, G + 30], [sx, hole_y, G + 30], [sx, hole_y, G]], 2.5,
         '3-core 3×0.5 mm². Leaves the sensor, crosses the back rim, drops into hole H-S{n} (hidden behind a shrub).', 'سلك الحساس')
    cyl(f'hole_s{n}', f'Cable hole H-S{n} (Ø12)', 'holes', '#000000', sx, hole_y, Z_DECK0 - 0.5, 14, 6, 'Ø12 hole through deck + grass', 'فتحة سلك')
    # shrub hiding the hole
    sph(f'shrub_s{n}', f'Shrub hiding hole H-S{n}', 'landscape', C['crown2'], sx + 14, hole_y + 2, GR + 10, 13, 'Foam shrub Ø26 – covers the cable drop', 'شجيرة تغطي الفتحة', sy=0.75)
    # plot sign
    box(f'sign{n}', f'Plot {n} name sign', 'landscape', C['plate'], x0 + 20, y0 - 8, GR, x0 + 70, y0 - 6, GR + 18,
        'Sign 50×18 mm on 2 pins', f'لافتة الأرض {n}')

# ----------------------------------------------------------------- utility zone: tank, pump, flow, manifold
# tank space (not bought yet) – reserved volume
TK = dict(x0=819, y0=842, x1=973, y1=961, h=220)
box('tank', f"Water tank – reserved space {TK['x1']-TK['x0']}×{TK['y1']-TK['y0']}×≤220", 'water', C['acrylic'], TK['x0'], TK['y0'], GR + 3, TK['x1'], TK['y1'], GR + 3 + TK['h'],
    'Space reserved for a clear plastic box ≈ 3–3.5 L (e.g. 150×115×200). Any tank that fits this footprint works.', 'مكان الخزان', opacity=0.35)
box('water', 'Water (level example)', 'water', C['water'], TK['x0'] + 4, TK['y0'] + 4, GR + 6, TK['x1'] - 4, TK['y1'] - 4, GR + 3 + 140,
    '', 'مياه', opacity=0.55)
# ultrasonic probe on the lid
cyl('us_probe', 'JSN-SR04T probe (on tank lid)', 'electronics', '#202020', 896, 901, GR + 3 + TK['h'], 22, 11,
    'Waterproof probe Ø22, looks down at the water. Blind zone ~20 cm → keep tank ≥ 25 cm tall, OR mount the probe 10 cm above the lid on a bracket.',
    'حساس منسوب المياه')
# pump R385 (90×40×35) lying on the pad, outside the tank
PUMP = (720, 930, 810, 970)
box('pump', 'Pump R385 12 V (diaphragm, self-priming)', 'water', C['pump'], PUMP[0], PUMP[1], GR + 3, PUMP[2], PUMP[3], GR + 3 + 35,
    'Real size 90×40×35 mm. NOT submersible: sits on the pad, suction hose goes into the tank. Hoses: Ø6 inner / Ø9 outer.',
    'طلمبة R385')
cyl('pump_motor', 'R385 motor can', 'water', '#9aa0a6', 780, 950, GR + 3 + 17.5, 35, 14, '', '', axis='x')
# flow meter YF-S201 (≈62×36×35, G1/2 male both ends)
FL = (649, 936, 711, 972)
box('pump_zone', 'Reserved pump zone 104 × 130 (around the R385)', 'water', '#ffd36b', 712, 842, GR + 3, 816, 972, GR + 4,
    'Free area around the R385. A replacement pump must fit ≈ 104×130 mm here (a 165×95 sprayer pump no longer fits). Same hole H-P and cable.',
    'مكان محجوز لطلمبة أكبر', opacity=0.25)
box('flow', 'Flow meter YF-S201', 'water', C['flow'], FL[0], FL[1], GR + 3, FL[2], FL[3], GR + 3 + 35,
    '≈ 62×36×35 mm, G½" male threads → needs 2 × (½" female → 6 mm barb) adapters. Range 1–30 L/min.',
    'حساس التدفق')
# manifold hose + 6 valves
VX = [165, 400, 560, 48, 283, 615]      # V1..V6 (V4 far left, see hose plan)
VY0, VY1 = 858, 942            # valve body along Y (84 long), inlet at back
for i, vx in enumerate(VX):
    n = i + 1
    box(f'valve{n}', f'Solenoid valve V{n} (½" plastic 12 V NC)', 'water', C['valve'], vx - 21.5, VY0, GR + 3, vx + 21.5, VY1, GR + 3 + 30,
        'Body ≈ 84×43×57 mm, ½" male threads; needs ≈0.02 MPa to open. Two ½"→6 mm barb adapters per valve.', f'محبس كهرباء V{n}')
    box(f'valvecoil{n}', f'Valve V{n} coil', 'water', C['coil'], vx - 15, VY0 + 22, GR + 33, vx + 15, VY0 + 62, GR + 60,
        'Coil 12 V; two spade terminals', 'ملف المحبس')
    # coil leads → hole beside the valve
    hv = (vx + 30, 891)
    tube(f'vlead{n}', f'Valve V{n} 12 V leads (visible)', 'wires', C['w_12'],
         [[vx + 15, VY0 + 42, GR + 52], [hv[0], VY0 + 42, GR + 52], [hv[0], hv[1], GR + 52], [hv[0], hv[1], G]], 2.2,
         'Twin 2×0.75 mm² (+ orange / − black). 5 cm visible, then down hole H-V{n}.', 'سلك المحبس')
    cyl(f'hole_v{n}', f'Cable hole H-V{n} (Ø12)', 'holes', '#000000', hv[0], hv[1], Z_DECK0 - 0.5, 14, 6, 'Ø12', 'فتحة سلك')
# hoses (Ø9 outer) ----------------------------------------------------
HZ = GR + 3 + 17.5               # centre height of pump/flow/valve ports
def hose(id, name, pts, note='', ar='خرطوم 6 مم'):
    tube(id, name, 'hoses', C['hose'], pts, 4.5, note or 'Silicone/PVC hose 6 mm ID × 9 mm OD', ar)
hose('h_suction', 'Hose: tank → pump (suction)', [[854, 902, GR + 20], [854, 902, GR + 3 + TK['h'] + 15], [814, 902, GR + 3 + TK['h'] + 15], [814, 950, HZ], [810, 950, HZ]],
     'Through a hole in the tank lid down to 1 cm above the bottom.')
hose('h_p2f', 'Hose: pump → flow meter', [[720, 950, HZ], [715, 950, HZ], [715, 954, HZ], [711, 954, HZ]])
hose('h_man', 'Manifold hose (flow meter → V4) with 5 tees + elbow', [[649, 954, HZ], [48, 954, HZ]], '6 mm hose + 5 × T 6 mm + 1 elbow at the V4 end; each tee drops to one valve inlet.')
for i, vx in enumerate(VX):
    hose(f'h_in{i+1}', f'Hose: manifold → V{i+1} inlet', [[vx, 954, HZ], [vx, VY1, HZ]])
# outlet hoses to drip points, visible on top, routed along paths
def plot_drip(n):
    for (pn, x0, y0) in PLOTS:
        if pn == n:
            return x0 + PLOT_W / 2, y0 + PLOT_D / 2 - 30
DRIP_ROUTE = {                       # every route is disjoint → no hose crosses another
    1: [(165, 858), (165, 801)],
    2: [(400, 858), (400, 801)],
    3: [(560, 858), (560, 801)],
    4: [(48, 858), (48, 488), (165, 488)],
    5: [(283, 858), (283, 488), (400, 488)],
    6: [(615, 858), (615, 809), (753, 809), (753, 488), (635, 488)],
}
HZ2 = GR + 3 + 4.5
for n in range(1, 7):
    pts = [[x, y, HZ2] for (x, y) in DRIP_ROUTE[n]]
    pts[0][2] = HZ
    pts.insert(1, [DRIP_ROUTE[n][0][0], DRIP_ROUTE[n][0][1] - 10, HZ2])
    dx, dy = plot_drip(n)
    # final run into the bed: over the rim down to the drip point
    last = pts[-1]
    if n <= 3:      # back row: hose arrives from behind (higher Y)
        rim = dy + 30 + PLOT_D / 2           # back edge of the bed
        pts += [[last[0], rim + 12, HZ2], [last[0], rim + 12, G + 30], [last[0], rim - 25, G + 30],
                [dx, rim - 25, G + 30], [dx, dy, G + 30], [dx, dy, SOIL_TOP + 4]]
    else:           # front row: hose runs on the middle path, enters over the bed's back edge
        rim = dy + 30 + PLOT_D / 2
        pts += [[last[0], rim + 12, HZ2], [last[0], rim + 12, G + 30], [last[0], rim - 25, G + 30],
                [dx, rim - 25, G + 30], [dx, dy, G + 30], [dx, dy, SOIL_TOP + 4]]
    hose(f'h_out{n}', f'Hose: V{n} outlet → Plot {n} drip point', pts,
         'Lies on the gravel path (visible, as requested); clip it down every 10 cm with U-pins.')
    cyl(f'drip{n}', f'Plot {n} drip stake', 'hoses', '#2d6cdf', dx, dy, SOIL_TOP - 15, 20, 3, 'Stake pinned into the soil; holds the dripper 4 mm above the surface', 'شوكة تثبيت')
    cyl(f'dripper{n}', f'Plot {n} adjustable dripper (0–70 L/h)', 'hoses', '#c62828', dx, dy, SOIL_TOP + 2, 16, 6,
        'Adjustable dripper on the hose end, set to ≈ 20–30 L/h (≈ 0.4 L/min). Keeps line pressure up and stops flooding.', 'نقاطة قابلة للتعديل', r2=4)

# ----------------------------------------------------------------- control box (inside the farm, right side)
WALL = 9
box('cbox_floor', 'Control box – floor', 'electronics', C['boxwall'], BOX_X0, BOX_Y0, G, BOX_X1, BOX_Y1, G + 6,
    f'3 mm MDF floor; outer box {BOX_X1-BOX_X0}×{BOX_Y1-BOX_Y0}×{BOX_H} mm; 2 × Ø30 grommet holes into the void', 'أرضية صندوق الكنترول')
for side, (a, b, c, d) in dict(front=(BOX_X0, BOX_Y0, BOX_X1, BOX_Y0 + WALL), back=(BOX_X0, BOX_Y1 - WALL, BOX_X1, BOX_Y1),
                               left=(BOX_X0, BOX_Y0 + WALL, BOX_X0 + WALL, BOX_Y1 - WALL), right=(BOX_X1 - WALL, BOX_Y0 + WALL, BOX_X1, BOX_Y1 - WALL)).items():
    box(f'cbox_{side}', f'Control box – {side} wall', 'electronics', C['boxwall'], a, b, G, c, d, G + BOX_H,
        '9 mm MDF painted matte black', 'جدار الصندوق')
box('cbox_lid', 'Control box – clear acrylic lid', 'lid', C['acrylic'], BOX_X0, BOX_Y0, G + BOX_H, BOX_X1, BOX_Y1, G + BOX_H + 3,
    '3 mm clear acrylic, hinged on the right wall, so judges can see the electronics', 'غطا أكريليك شفاف', opacity=0.18)
IX0 = BOX_X0 + WALL + 10          # inner working origin
FZ = G + 6 + 5                    # board standoff height
GX, GY1, GY2 = 940, 760, 487      # grommets G1 / G2
def comp(id, name, col, x0, y0, w, d, h, note, ar):
    box(id, name, 'electronics', col, x0, y0, FZ, x0 + w, y0 + d, FZ + h, note, ar)
# 12 V PSU brick, splitter, fuse  (back of box = near valves)
comp('psu12', '12 V 10 A metal PSU (screw terminals)', '#b9bec3', 797, 582, 98, 199, 38, 'Typical S-120-12: 199×98×38 mm. Terminals face the back. Enough for the R385 now and a bigger pump later, no rewiring.', 'باور سبلاي معدني 12 فولت 10 أمبير')
comp('fuse', 'Inline blade-fuse holder (5 A now, 7.5 A if pump upgraded)', C['fuse'], 906, 600, 18, 80, 14, 'On V+ right after the PSU; 1.5 mm² leads', 'فيوز')
comp('relay1', 'Relay module #1 (4-ch, 5 V)', C['relay'], 797, 515, 76, 56, 19, 'Real size 76×56×19 mm. Pump + V1–V3.', 'ريليه 1')
comp('relay2', 'Relay module #2 (4-ch, 5 V)', C['relay'], 883, 515, 76, 56, 19, 'Real size 76×56×19 mm. V4–V6 (+1 spare).', 'ريليه 2')
comp('bboard', 'Breadboard 830 pt', C['bb'], 797, 392, 165, 55, 10, '165×55×10 mm. Power rails + 2 voltage dividers.', 'بريدبورد')
comp('ads1', 'ADS1115 #1 (0x48)', C['ads'], 806, 352, 28, 17, 3, '28×17 mm on 10 mm standoffs. S1–S3.', 'ADS1115 رقم 1')
comp('ads2', 'ADS1115 #2 (0x49)', C['ads'], 850, 352, 28, 17, 3, '28×17 mm on 10 mm standoffs. S4–S6.', 'ADS1115 رقم 2')
comp('pi', 'Raspberry Pi 4 (in a case)', C['pi'], 806, 275, 95, 66, 28, 'Pi 85×56 in a vented case ≈ 95×66×28. USB-C faces the right wall.', 'راسبيري باي 4')
comp('jsnboard', 'JSN-SR04T driver board', '#1b6b3a', 900, 352, 41, 28, 8, '41×28 mm', 'بورد حساس المنسوب')
cyl('grommet1', 'Grommet G1 (Ø30) – all field cables', 'holes', '#000000', GX, GY1, Z_DECK0 - 0.5, 20, 15, 'Box floor + deck: every under-deck cable comes up here', 'فتحة دخول الكابلات')
cyl('grommet2', 'Grommet G2 (Ø30) – sensor cables row 4-6', 'holes', '#000000', GX, GY2, Z_DECK0 - 0.5, 20, 15, 'Second entry for the middle duct', 'فتحة دخول الكابلات 2')
cyl('grommet3', 'Grommet G3 (Ø20) – mains cords out', 'holes', '#000000', 912, 770, Z_DECK0 - 0.5, 20, 10, 'Two mains cords go down and out of the back notch to a power strip', 'خروج كابلات الكهربا')

# ----------------------------------------------------------------- under-deck ducts + cables (hidden)
DZ = Z_BASE1 + 5                  # duct bottom
box('duct_back', 'Cable duct D1 (back) 25×25', 'void', C['duct'], 46, 791, DZ, 937, 816, DZ + 25,
    'PVC trunking 25×25 glued to the base, under the back path, ends below G1', 'مجرى كابلات خلفي', opacity=0.35)
box('duct_mid', 'Cable duct D2 (middle) 25×25', 'void', C['duct'], 46, 476, DZ, 952, 501, DZ + 25,
    'PVC trunking 25×25 under the middle path, ends below G2', 'مجرى كابلات أوسط', opacity=0.35)
box('duct_ut', 'Cable duct D3 (utility) 25×25', 'void', C['duct'], 62, 874, DZ, 937, 899, DZ + 25,
    'Under the utility pad: valves, pump, flow meter, ultrasonic', 'مجرى كابلات الخدمات', opacity=0.35)
box('duct_riser', 'Duct link D3→D1', 'void', C['duct'], 912, 816, DZ, 937, 874, DZ + 25, 'Short connecting piece', 'وصلة مجرى', opacity=0.35)
CZ = DZ + 12
def uwire(id, name, col, pts, note, ar):
    tube(id, name, 'void', col, pts, 3.0, note, ar)
for n, x0, y0 in PLOTS:
    tx0 = x0 + (PLOT_W - TRAY_W) / 2
    sx = tx0 + TRAY_W / 2
    hy = y0 + PLOT_D + 12
    gx, gy = (GX, GY1) if n <= 3 else (GX, GY2)
    duct_y = 803 if n <= 3 else 488
    uwire(f'u_s{n}', f'Sensor S{n} cable (under deck)', C['w_sensor'],
          [[sx, hy, G], [sx, hy, CZ], [sx, duct_y, CZ], [gx, duct_y, CZ], [gx, gy, CZ], [gx, gy, G + 6]],
          '3-core cable, runs in the duct to the grommet', 'سلك حساس تحت الأرضية')
for i, vx in enumerate(VX):
    hx, hy = vx + 30, 891
    uwire(f'u_v{i+1}', f'Valve V{i+1} cable (under deck)', C['w_12'],
          [[hx, hy, G], [hx, hy, CZ + 3], [hx, 886, CZ + 3], [924, 886, CZ + 3], [924, 803, CZ + 3], [GX, 803, CZ + 3], [GX, GY1, G + 6]],
          'Twin 2×0.75 mm²', 'سلك محبس تحت الأرضية')
cyl('hole_p', 'Cable hole H-P (pump)', 'holes', '#000000', 765, 918, Z_DECK0 - 0.5, 14, 6, 'Ø12', 'فتحة سلك الطلمبة')
cyl('hole_f', 'Cable hole H-F (flow)', 'holes', '#000000', 680, 925, Z_DECK0 - 0.5, 14, 6, 'Ø12', 'فتحة سلك التدفق')
cyl('hole_u', 'Cable hole H-U (ultrasonic)', 'holes', '#000000', 809, 836, Z_DECK0 - 0.5, 14, 6, 'Ø12', 'فتحة سلك المنسوب')
tube('pump_lead', 'Pump leads (visible)', 'wires', C['w_12'], [[765, 930, GR + 20], [765, 918, GR + 20], [765, 918, G]], 2.2, '5 cm visible', 'سلك الطلمبة')
tube('flow_lead', 'Flow meter leads (visible)', 'wires', C['w_flow'], [[680, 936, GR + 25], [680, 925, GR + 25], [680, 925, G]], 2.2, '3 wires red/black/yellow', 'سلك التدفق')
tube('us_lead', 'Ultrasonic probe cable (visible)', 'wires', C['w_us'],
     [[896, 901, GR + 3 + TK['h'] + 22], [896, 901, GR + 3 + TK['h'] + 32], [896, 836, GR + 3 + TK['h'] + 32], [809, 836, GR + 3 + TK['h'] + 32], [809, 836, G]], 2.2,
     'Probe cable 2.5 m (comes with the sensor); coil the extra under the deck', 'سلك حساس المنسوب')
for id, nm, col, hx, hy, z in [('u_p', 'Pump cable (under deck)', C['w_12'], 765, 918, CZ + 6), ('u_f', 'Flow cable (under deck)', C['w_flow'], 680, 925, CZ - 3),
                               ('u_u', 'Ultrasonic cable (under deck)', C['w_us'], 809, 836, CZ)]:
    uwire(id, nm, col, [[hx, hy, G], [hx, hy, z], [hx, 884, z], [926, 884, z],
                         [926, 807, z], [GX, 807, z], [GX, GY1, G + 6]], 'In duct D3 → D1 → G1', 'سلك تحت الأرضية')
uwire('u_mains', 'Mains cords (12 V PSU + Pi PSU)', C['w_mains'],
      [[912, 770, G + 6], [912, 770, CZ], [912, DECK + 40, CZ]], 'Out through the 60×40 notch in the back frame to a power strip', 'كابل الكهربا')

# ----------------------------------------------------------------- landscape (1:50)
# fence: posts every 60 mm (3 m), 40 mm tall (2 m), 25 mm in from edge, gate gap at front X 490..550
posts = []
L0, L1 = FENCE_IN, DECK - FENCE_IN
def add_posts(a, b, fixed, along):
    n = int(round((b - a) / 60))
    for i in range(n + 1):
        t = a + (b - a) * i / n
        x, y = (t, fixed) if along == 'x' else (fixed, t)
        if along == 'x' and fixed == L0 and 368 < x < 432:
            continue
        posts.append((x, y))
add_posts(L0, L1, L0, 'x'); add_posts(L0, L1, L1, 'x'); add_posts(L0 + 60, L1 - 60, L0, 'y'); add_posts(L0 + 60, L1 - 60, L1, 'y')
OBJ.append(dict(id='fence_posts', kind='posts', name='Fence posts (Ø3 × 40, every 60 mm)', ar='أعمدة السور', layer='landscape',
                color=C['fence'], pts=posts, r=1.5, z0=GR, h=40, note=f'{len(posts)} posts, Ø3 mm steel rod / skewer painted silver = 2 m real', part=True))
for id, (a, b, c, d) in dict(fm_f1=(L0, L0, 368, L0), fm_f2=(432, L0, L1, L0), fm_b=(L0, L1, L1, L1),
                             fm_l=(L0, L0, L0, L1), fm_r=(L1, L0, L1, L1)).items():
    box(id, 'Fence mesh', 'landscape', C['mesh'], min(a, c) - (0.5 if a == c else 0), min(b, d) - (0.5 if b == d else 0), GR + 2,
        max(a, c) + (0.5 if a == c else 0), max(b, d) + (0.5 if b == d else 0), GR + 38,
        'Metal mesh / tulle strip 36 mm high', 'شبك السور', opacity=0.45)
box('gate', 'Gate (3 m)', 'landscape', '#e0e0e0', 370, L0 - 1, GR, 430, L0 + 1, GR + 34, '60×34 mm', 'البوابة', opacity=0.9)
# trees (6–8 m) : trunk Ø6, height 120–160
TREES = [(46, 46, 150), (230, 100, 120), (961, 46, 140), (908, 54, 120), (692, 46, 130), (977, 154, 140), (978, 223, 120)]
TREES = [t for t in TREES if t[2] > 0]
for i, (x, y, h) in enumerate(TREES):
    cyl(f'trunk{i+1}', f'Tree {i+1} trunk', 'landscape', C['trunk'], x, y, GR, h * 0.45, 3, f'Model tree {h} mm = {real(h):.0f} m real', 'جذع شجرة')
    sph(f'crown{i+1}', f'Tree {i+1} crown', 'landscape', C['crown'] if i % 2 else C['crown2'], x, y, GR + h * 0.68, h * 0.24,
        f'Tree {h} mm tall (1:50 = {real(h):.1f} m), crown Ø{h*0.48:.0f}', 'شجرة', sy=1.25)
# shed (3×4 m, 2.5 m) front-left lawn
box('shed', 'Storage shed (3×4 m)', 'landscape', C['shed'], 83, 66, GR, 163, 126, GR + 50, '80×60×50 mm + roof = 4×3×2.5 m real', 'الكوخ / المخزن')
box('shed_roof', 'Shed roof', 'landscape', C['roof'], 77, 61, GR + 50, 169, 131, GR + 56, '', 'سقف الكوخ')
# lamp posts (4 m = 80 mm), along paths
LAMPS = [(48, 146), (283, 146), (518, 146), (753, 146), (29, 331), (29, 661), (777, 346), (777, 677)]
for i, (x, y) in enumerate(LAMPS):
    cyl(f'lamp{i+1}', f'Lamp post {i+1}', 'landscape', C['lamp'], x, y, GR, 80, 1.5, '80 mm = 4 m real. Optional: warm 3 mm LED on 5 V (not in the circuit).', 'عمود إنارة')
    sph(f'bulb{i+1}', f'Lamp {i+1} head', 'landscape', C['bulb'], x, y, GR + 82, 4, '', '')
# shrubs along fence (front lawn)
for i, (x, y) in enumerate([(300, 46), (350, 46), (492, 46), (554, 46), (615, 46), (323, 120), (462, 120), (29, 231), (29, 431), (29, 585), (769, 108)]):
    sph(f'shrub{i+1}', 'Shrub (1 m)', 'landscape', C['crown2'] if i % 2 else C['crown'], x, y, GR + 9, 11, 'Ø22 mm foam shrub = ~1 m real', 'شجيرة', sy=0.8)
# name plate on the base front margin
box('nameplate', 'Name plate', 'base', '#f5f5f5', 200, -42, Z_BASE1, 700, -12, Z_BASE1 + 2,
    '500×30 mm engraved / printed: "SMART FARM – IoT Irrigation & Monitoring – Computer Engineering Graduation Project"', 'لوحة الاسم')
box('scalebar', 'Scale bar 1:50 (100 mm = 5 m)', 'base', '#ffffff', 760, -32, Z_BASE1, 860, -22, Z_BASE1 + 2, 'Print a scale bar: 100 mm = 5 m', 'مقياس الرسم')

# ----------------------------------------------------------------- dimensions
dim('overall', (-BM, -BM - 40, Z_BASE1), (DECK + BM, -BM - 40, Z_BASE1), f'{BASE} (base)')
dim('overall', (0, -60, G), (DECK, -60, G), f'{DECK} (deck)')
dim('overall', (-BM - 40, -BM, Z_BASE1), (-BM - 40, DECK + BM, Z_BASE1), f'{BASE}')
dim('overall', (-60, 0, G), (-60, DECK, G), f'{DECK}')
dim('overall', (DECK + BM + 30, 0, 0), (DECK + BM + 30, 0, G), f'{G} (top of deck)')
dim('plots', (PX[0], ROW_FRONT_Y - 25, GR + 25), (PX[0] + PLOT_W, ROW_FRONT_Y - 25, GR + 25), f'{PLOT_W} ({real(PLOT_W):.0f} m)')
dim('plots', (PX[0] - 25, ROW_FRONT_Y, GR + 25), (PX[0] - 25, ROW_FRONT_Y + PLOT_D, GR + 25), f'{PLOT_D} ({real(PLOT_D):.0f} m)')
dim('plots', (PX[0] + PLOT_W, ROW_FRONT_Y + 60, GR + 25), (PX[1], ROW_FRONT_Y + 60, GR + 25), f'{PX[1]-PX[0]-PLOT_W} path')
dim('plots', (0, ROW_BACK_Y + 180, GR + 25), (PX[0], ROW_BACK_Y + 180, GR + 25), f'{PX[0]}')
dim('plots', (40, ROW_FRONT_Y + PLOT_D, GR + 25), (40, ROW_BACK_Y, GR + 25), f'{ROW_BACK_Y-ROW_FRONT_Y-PLOT_D}')
dim('plots', (PX[2] + PLOT_W + 5, 0, GR + 25), (PX[2] + PLOT_W + 5, ROW_FRONT_Y, GR + 25), f'{ROW_FRONT_Y}')
dim('plots', (PX[2] + PLOT_W + 5, ROW_BACK_Y, GR + 25), (PX[2] + PLOT_W + 5, ROW_BACK_Y + PLOT_D, GR + 25), f'{PLOT_D}')
dim('box', (BOX_X0, BOX_Y0 - 20, G + BOX_H), (BOX_X1, BOX_Y0 - 20, G + BOX_H), f'{BOX_X1-BOX_X0}')
dim('box', (BOX_X1 + 20, BOX_Y0, G + BOX_H), (BOX_X1 + 20, BOX_Y1, G + BOX_H), f'{BOX_Y1-BOX_Y0}')
dim('box', (BOX_X1 + 20, BOX_Y0, G), (BOX_X1 + 20, BOX_Y0, G + BOX_H), f'{BOX_H}')
dim('box', (DECK - 0, BOX_Y0 - 20, G + BOX_H), (BOX_X1, BOX_Y0 - 20, G + BOX_H), f'{DECK-BOX_X1}')
dim('utility', (UT_X0, UT_Y1 + 15, GR + 5), (UT_X1, UT_Y1 + 15, GR + 5), f'{UT_X1-UT_X0}')
dim('utility', (VX[3], VY0 - 25, GR + 70), (VX[0], VY0 - 25, GR + 70), f'{VX[0]-VX[3]} c/c')
dim('utility', (TK['x0'], TK['y0'] - 10, GR + 230), (TK['x1'], TK['y0'] - 10, GR + 230), f"{TK['x1']-TK['x0']} (tank)")
dim('void', (DECK + 30, 300, Z_BASE1), (DECK + 30, 300, Z_DECK0), '60 void')
dim('void', (DECK + 30, 300, Z_DECK0), (DECK + 30, 300, Z_DECK1), '12 deck')
dim('void', (PX[0] + 15, ROW_FRONT_Y + 15, Z_BASE1), (PX[0] + 15, ROW_FRONT_Y + 15, Z_BASE1 + TRAY_H), '90 tray')
dim('landscape', (TREES[0][0] + 20, TREES[0][1], GR), (TREES[0][0] + 20, TREES[0][1], GR + TREES[0][2]), f'{TREES[0][2]} (7.5 m)')
dim('landscape', (LAMPS[0][0] + 10, LAMPS[0][1], GR), (LAMPS[0][0] + 10, LAMPS[0][1], GR + 84), '84 (4 m)')
dim('landscape', (L0 + 70, L0 - 8, GR), (L0 + 70, L0 - 8, GR + 40), '40 fence (2 m)')

# ----------------------------------------------------------------- checks
def bbox(o):
    if o['kind'] == 'box':
        return o['x0'], o['y0'], o['z0'], o['x1'], o['y1'], o['z1']
    return None

problems = []
solid_layers = {'electronics', 'water'}
bx = [(o, bbox(o)) for o in OBJ if o['kind'] == 'box' and o['layer'] in solid_layers and o['opacity'] >= 0.3]
skip = {('tank', 'water'), }
for i in range(len(bx)):
    for j in range(i + 1, len(bx)):
        a, A = bx[i]; b, B = bx[j]
        if (a['id'], b['id']) in skip or (b['id'], a['id']) in skip:
            continue
        if a['id'].startswith('cbox') and b['id'].startswith('cbox'):
            continue
        if a['id'].startswith('valve') and b['id'].startswith('valvecoil') and a['id'][-1] == b['id'][-1]:
            continue
        if a['id'].startswith('sensor') and b['id'].startswith('sensorjst'):
            continue
        ov = [min(A[k + 3], B[k + 3]) - max(A[k], B[k]) for k in range(3)]
        if all(v > 0.5 for v in ov):
            problems.append(f"overlap {a['id']} / {b['id']} {ov}")
# trays must not hit joists
for n, x0, y0 in PLOTS:
    tx0 = x0 + (PLOT_W - TRAY_W) / 2
    for jx in JOIST_X:
        if tx0 - 1 < jx + 9 and tx0 + TRAY_W + 1 > jx - 9:
            problems.append(f'tray{n} hits joist at {jx}')
# box contents inside box
inner = (BOX_X0 + WALL, BOX_Y0 + WALL, BOX_X1 - WALL, BOX_Y1 - WALL)
for o in OBJ:
    if o['kind'] == 'box' and o['id'] in ('psu12', 'fuse', 'splitter', 'relay1', 'relay2', 'bboard', 'ads1', 'ads2', 'pi', 'jsnboard'):
        if not (o['x0'] >= inner[0] and o['x1'] <= inner[2] and o['y0'] >= inner[1] and o['y1'] <= inner[3]):
            problems.append(f"{o['id']} outside control box")
        if o['z1'] > G + BOX_H:
            problems.append(f"{o['id']} taller than box")

if __name__ == '__main__':
    print('objects:', len(OBJ), ' dims:', len(DIMS))
    print('problems:', problems or 'none')
    json.dump(dict(objects=OBJ, dims=DIMS, scale=SCALE, G=G, deck=DECK, base=BASE), open('scene.json', 'w'))
