"""Tools for fitting trim panels and bevelled strips to the bumper skins."""
from math import ceil, pi, sin

from .body import bumper
from .mesh import BLACK, LOW, V, grid, line, n, path, sample, strip


class Fascia:
    def __init__(self, side, back):
        self.side = side
        self.back = back
        self.normal = (side*.57, 1 if back else -1, 0)

    def __call__(self, u, z, depth=0):
        return bumper(self.side if u >= 0 else -self.side, self.back, abs(u), z, depth)

    def seam(self, points, depth, radius=2, color=BLACK, part="Moulding", steps=None):
        if LOW:
            # A camera-facing tube wastes four triangles per segment on
            # small gaps. Keep their width in the panel's own tangent plane.
            rows = []
            for i, (u, z) in enumerate(points):
                tangent = V(points[min(len(points)-1, i+1)])-V(points[max(0, i-1)])
                du, dz = tangent.normalized()*radius
                rows.append([self(u+dz, z-du, depth+1), self(u-dz, z+du, depth+1)])
            grid(part, rows, self.normal, color)
            return
        line(part, [self(u, z, depth) for u, z in points], radius, color, steps=steps or n(4, 3))

    def band(self, material, profile, depth, color=None, *, across=False,
             edge=0, wall=0, cuts=None, step=None):
        """Loft between lower/upper edges or, when across, inner/outer edges.

        Return walls fold back into the body. Trim that continues through
        the centre plane leaves this edge open to its mirrored half.
        """
        stations = []
        step = step or n(36, 74)
        for a, b in zip(profile, profile[1:]):
            steps = max(1, ceil((b[0]-a[0])/step))
            if across and material == "Lens" and not LOW:
                # Follow the swept corners even where the height barely
                # changes. A long chord through the skin cuts the lens off.
                steps = max(steps, ceil(max(abs(b[1]-a[1]), abs(b[2]-a[2]))/68))
            stations.extend(path([a, b], steps)[:-1])
        stations.append(profile[-1])
        count = cuts or max(1, ceil(max(b-a for _, a, b in profile)/n(54, 110)))

        def row(t, a, b):
            return [(r, t) if across else (t, r) for r in sample(a, b, count)]
        uv = [row(*p) for p in stations]
        grid(material, [[self(u, z, depth) for u, z in r] for r in uv], self.normal, color)
        if LOW and material == "Lens":
            wall = 0
        if wall or edge:
            border = [r[0] for r in uv]+uv[-1][1:-1]+[r[-1] for r in reversed(uv)]
            if profile[0][0] != 0 or across:
                border += uv[0][-2:0:-1]+[border[0]]
            if wall:
                outside = [self(u, z, depth) for u, z in border]
                inside = [self(u, z, depth-wall) for u, z in border]
                # A counterclockwise border seen from the front needs its
                # first row at the base of the return.
                if across ^ (self.side < 0) ^ self.back:
                    outside, inside = inside, outside
                grid(material, [inside, outside], None, color)
            if edge:
                self.seam(border, depth, edge)

    def prisms(self, profile, depth, amber):
        """Cut-glass return on a silver backing. Each little facet gets its
        own normal, while the amber core shows through the centre cells."""
        silver = ["777F87", "EEF0F4", "AFB5B7", "F8F9F7", "8B949A", "CDCFD1"]
        cells = []
        for a, b in zip(profile, profile[1:]):
            cells.extend(path([a, b], ceil((b[0]-a[0])/n(9, 21)))[:-1])
        cells.append(profile[-1])
        layers = n(7, 2)
        for i, (a, b) in enumerate(zip(cells, cells[1:])):
            def point(c, t):
                u, lo, hi, slope = c
                k = 1.6*sin(pi*t)+1.25*sin(u*.206+t*3)+.48*sin(u*.09+t*16)
                return self(u+slope*t, lo+t*(hi-lo), depth+k)
            for j in range(layers):
                t = j/layers
                color = silver[(i*7+j*3+i*j)%len(silver)]
                core = ((a[0]-amber)/24)**2+((t-.43)/.41)**2
                if core < 1:
                    color = ("A65216", "F19832", "E8B575", "956949")[(i+j)%4]
                grid("Optics", [[point(c, q) for c in (a, b)] for q in (t, t+1/layers)],
                     self.normal, [color, "888F93" if i%3 else "EAEDF1", "DBDEE2", color])

    def brightwork(self, section, depth, *, material="Chrome", shades=None, relief=4, steps=1):
        """A domed cross-section running between two rails in panel space."""
        shades = shades or ["494F57", "F5F6F9", "D7DBE0", "F9FAFB", "727A80"]
        if LOW:
            shape = [(0, 0), (.52, 1), (1, .12)]
            shades = [shades[0], shades[2], shades[-1]]
        else:
            shape = [(0, 0), (.09, .49), (.42, 1), (.93, .59), (1, .12)]
        rows = []
        for u0, z0, u1, z1 in path(section, steps):
            rows.append([self(u0+t*(u1-u0), z0+t*(z1-z0), depth+h*relief) for t, h in shape])
        strip(material, rows, self.normal, shades)
