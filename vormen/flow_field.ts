import {
  Drawing,
  loadPalette,
  MetadataBuilder,
  Noise,
  PathBuilder,
  Point,
  Random,
  Scheme,
  Settings,
  type SettingsData,
  StandardSize,
  Vector,
  Vormen,
} from "@berkes/vormen";
import { Path } from "@svgdotjs/svg.js";
import findPathIntersections from "path-intersection";

function inMoon(center: Point, radius: number, point: Point): boolean {
  return center.dist(point) < radius;
}

/**
 * The moon boundary as a closed polygon path string. Used for path
 * intersection: findPathIntersections misses hits on the arc-based moon path,
 * but is exact on line segments.
 */
function moonBoundaryPath(center: Point, radius: number, segments = 128): string {
  const parts: string[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    parts.push(
      `${i === 0 ? "M" : "L"}${center.x + radius * Math.cos(a)} ${
        center.y + radius * Math.sin(a)
      }`,
    );
  }
  return parts.join("") + "Z";
}

/**
 * Cut a path at the moon boundary: split it at every intersection with the
 * moon circle and keep only the pieces that lie inside the moon.
 */
function cutPathAtMoon(
  path: PathBuilder,
  moonBoundary: string,
  moonCenter: Point,
  radius: number,
): PathBuilder[] {
  const vertices = path.points;
  // Build the path string by hand: PathBuilder.build() duplicates the first
  // point as a zero-length "L" segment, which shifts segment indices by one.
  const pathString = "M" + vertices.map((p) => `${p.x} ${p.y}`).join("L");
  const hits = findPathIntersections(pathString, moonBoundary)
    .sort((a, b) => a.segment1 - b.segment1 || a.t1 - b.t1);

  // map segment index back to vertex index: vertex k -> segment k+1
  const cuts = hits.map((h) => ({
    segIndex: h.segment1 - 1, // vertex before the crossing edge
    point: new Point(h.x, h.y),
  }));

  // Split the vertices into pieces at every cut point.
  const pieces: Point[][] = [];
  let current: Point[] = [vertices[0]];
  let cutIdx = 0;
  for (let i = 1; i < vertices.length; i++) {
    while (cutIdx < cuts.length && cuts[cutIdx].segIndex === i - 1) {
      current.push(cuts[cutIdx].point);
      pieces.push(current);
      current = [cuts[cutIdx].point];
      cutIdx++;
    }
    current.push(vertices[i]);
  }
  pieces.push(current);

  // Keep only the pieces whose center lies inside the moon. This also drops
  // paths that never touch the moon and keeps closed loops that are fully
  // inside.
  return pieces
    .filter((piece) => {
      const cx = piece.reduce((sum, p) => sum + p.x, 0) / piece.length;
      const cy = piece.reduce((sum, p) => sum + p.y, 0) / piece.length;
      return inMoon(moonCenter, radius, new Point(cx, cy));
    })
    .map((piece) => new PathBuilder(piece));
}

/**
 * NoiseField - A 2D grid of sampled noise values in drawing coordinates.
 *
 * Values are stored row-major: values[row][col]. Vertex (col, row) sits at
 * origin + (col * cellSize, row * cellSize) in drawing coordinates.
 */
class NoiseField {
  readonly origin: Point;
  readonly cellSize: number;
  private _values: number[][];

  constructor(origin: Point, cellSize: number, values: number[][]) {
    this.origin = origin;
    this.cellSize = cellSize;
    this._values = values;
  }

  /**
   * Sample a noise field on a lattice covering `width` x `height` in drawing
   * units, starting at `origin`.
   */
  static sample(
    noise: Noise,
    origin: Point,
    width: number,
    height: number,
    cellSize: number,
    scale: number,
  ): NoiseField {
    const cols = Math.floor(width / cellSize) + 1;
    const rows = Math.floor(height / cellSize) + 1;
    const values: number[][] = [];
    for (let row = 0; row < rows; row++) {
      const line: number[] = [];
      for (let col = 0; col < cols; col++) {
        line.push(
          noise.get(
            origin.x + col * cellSize,
            origin.y + row * cellSize,
            scale,
          ),
        );
      }
      values.push(line);
    }
    return new NoiseField(origin, cellSize, values);
  }

  get cols(): number {
    return this._values[0]?.length ?? 0;
  }

  get rows(): number {
    return this._values.length;
  }

  value(col: number, row: number): number {
    return this._values[row][col];
  }

  /** Drawing coordinates of vertex (col, row). */
  pointAt(col: number, row: number): Point {
    return new Point(
      this.origin.x + col * this.cellSize,
      this.origin.y + row * this.cellSize,
    );
  }
}

/**
 * Isolines - Extracts contour lines from a NoiseField using marching squares.
 *
 * `at(threshold)` returns one polyline per contour: a list of Points in
 * drawing coordinates, ready for `new PathBuilder(points)` and `path.plot()`.
 */
class Isolines {
  constructor(private field: NoiseField) {}

  /**
   * All contours where the field crosses `threshold`, as chained polylines
   * of Points. Closed loops end where they started.
   */
  at(threshold: number): Point[][] {
    return this._chain(this._segments(threshold));
  }

  /**
   * Marching squares: for every cell, find the edges where the field crosses
   * the threshold and emit the segment(s) between the interpolated crossings.
   */
  private _segments(threshold: number): Point[][] {
    const segments: Point[][] = [];
    for (let row = 0; row < this.field.rows - 1; row++) {
      for (let col = 0; col < this.field.cols - 1; col++) {
        // Corners: 0=top-left, 1=top-right, 2=bottom-right, 3=bottom-left.
        const corners = [0, 1, 2, 3].map((i) => {
          const c = [col, col + 1, col + 1, col][i];
          const r = [row, row, row + 1, row + 1][i];
          return { p: this.field.pointAt(c, r), v: this.field.value(c, r) };
        });
        // Edges in order: top (0-1), right (1-2), bottom (2-3), left (3-0).
        const crossings: Point[] = [];
        for (let e = 0; e < 4; e++) {
          const a = corners[e];
          const b = corners[(e + 1) % 4];
          if ((a.v >= threshold) === (b.v >= threshold)) continue;
          const t = (threshold - a.v) / (b.v - a.v);
          crossings.push(
            new Point(a.p.x + t * (b.p.x - a.p.x), a.p.y + t * (b.p.y - a.p.y)),
          );
        }
        if (crossings.length === 2) {
          segments.push([crossings[0], crossings[1]]);
        } else if (crossings.length === 4) {
          // Saddle: disambiguate with the cell's average value.
          const center =
            (corners[0].v + corners[1].v + corners[2].v + corners[3].v) / 4;
          if (center >= threshold) {
            segments.push(
              [crossings[0], crossings[1]],
              [crossings[2], crossings[3]],
            );
          } else {
            segments.push(
              [crossings[1], crossings[2]],
              [crossings[3], crossings[0]],
            );
          }
        }
      }
    }
    return segments;
  }

  /**
   * Chain loose segments into polylines by matching endpoints.
   */
  private _chain(segments: Point[][]): Point[][] {
    if (segments.length === 0) return [];
    // A shared edge is interpolated from both neighbouring cells, so match
    // endpoints with a small quantization instead of exact equality.
    const key = (p: Point) =>
      `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)}`;
    const adjacency = new Map<string, { seg: number; end: 0 | 1 }[]>();
    segments.forEach((s, i) => {
      ([[key(s[0]), 0], [key(s[1]), 1]] as const).forEach(([k, end]) => {
        const list = adjacency.get(k) ?? [];
        list.push({ seg: i, end });
        adjacency.set(k, list);
      });
    });

    const used = new Set<number>();
    const lines: Point[][] = [];
    for (let i = 0; i < segments.length; i++) {
      if (used.has(i)) continue;
      used.add(i);
      const line = [segments[i][0], segments[i][1]];
      let grew = true;
      while (grew) {
        grew = false;
        for (const atStart of [true, false]) {
          const tip = atStart ? line[0] : line[line.length - 1];
          const entry = adjacency.get(key(tip))?.find((e) => !used.has(e.seg));
          if (!entry) continue;
          used.add(entry.seg);
          const s = segments[entry.seg];
          const next = entry.end === 0 ? s[1] : s[0];
          if (atStart) line.unshift(next);
          else line.push(next);
          grew = true;
        }
      }
      lines.push(line);
    }
    return lines;
  }
}

function flowDirection(
  noise: Noise,
  p: Point,
  scale: number,
  eps: number,
): Vector | null {
  const nx1 = noise.get(p.x - eps, p.y, scale);
  const nx2 = noise.get(p.x + eps, p.y, scale);
  const ny1 = noise.get(p.x, p.y - eps, scale);
  const ny2 = noise.get(p.x, p.y + eps, scale);

  // Gradient of the noise, as a Vector.
  const gradient = new Vector(
    (nx2 - nx1) / (2 * eps),
    (ny2 - ny1) / (2 * eps),
  );

  // A dead point: the slope is zero, direction is undefined.
  if (gradient.length < 1e-9) return null;

  // Rotate -90 degrees: (dx, dy) becomes (dy, -dx). This is the curl.
  return gradient.rotate(-Math.PI / 2).normalized;
}

const defaultSettings = {
  seed: 1234,
  filename: "saves/flow_field-${settings.seed}.svg",
  flowfieldScale: 0.001,
  lineWidth: 3,
  scheme: "SilverCharcoal",
};

async function draw(rawSettings: SettingsData): Promise<string> {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const palette = await loadPalette(settings.scheme);
  const scheme = new Scheme(palette, { bg: "coal", main: "silver" });

  const metadata = new MetadataBuilder()
    .title("Moon")
    .description("The moon cutout in flow fields")
    .author("Bèr Kessels")
    .copyright("Copyright 2026 Bèr Kessels")
    .date(new Date())
    .url("https://github.com/berkes/art/vormen/")
    .license("https://creativecommons.org/licenses/by/4.0/")
    .keywords(["moon", "noise", "generative", "plotter"])
    .settings(settings.asRecord()) // store the seed and other settings as JSON
    .build();

  const drawing = new Drawing()
    .withMargin(40)
    .withStandardSize(StandardSize.A5)
    .withBackgroundColor(scheme.get("bg"))
    .withMetadata(metadata);

  const canvas = drawing.build();

  const rand = new Random(settings.seed);
  const noise = new Noise(settings.seed);

  const seeds: Point[] = [];
  const angle = Math.PI / 3.0;
  const dirLine = new Vector(Math.cos(angle), Math.sin(angle));
  const dirNormal = dirLine.rotate(rand.between(0, Math.PI));

  const diagnoalLength = Math.hypot(drawing.width, drawing.height);
  const w = diagnoalLength / 2.0;
  const pitchAcross = settings.lineWidth * 3;

  const radius = Math.min(drawing.width, drawing.height) / 4.0;
  const moonCenter = rand.point({
    x: radius,
    y: radius,
    width: drawing.width - radius,
    height: drawing.height - radius,
  });

  for (let offset = -w; offset < w; offset += pitchAcross) {
    const seed = moonCenter.add(dirNormal.scale(offset));
    if (
      seed.x < 0 || seed.x > drawing.width || seed.y < 0 ||
      seed.y > drawing.height
    ) continue;
    seeds.push(seed);
  }

  const eps = 5;
  const stepLength = settings.lineWidth;
  const maxSteps = 1000 / stepLength; // Max thousand units long

  const paths: PathBuilder[] = [];

  seeds.forEach((seed) => {
    [1, -1].forEach((sign) => {
      let pathData = new PathBuilder([seed]);
      let current = seed;
      for (let i = 0; i < maxSteps; i++) {
        const dir = flowDirection(noise, current, settings.flowfieldScale, eps);
        if (dir === null) break;

        const next = current.add(dir.scale(stepLength * sign));
        if (
          next.x < 0 || next.x > drawing.width || next.y < 0 ||
          next.y > drawing.height
        ) break;

        pathData = pathData.push(next);
        current = next;
      }
      paths.push(pathData);
    });
  });

  // Prepare the moon
  const cx = moonCenter.x;
  const cy = moonCenter.y;
  const rx = radius;
  const ry = radius;
  const moon = new Path().plot([
    ["M", cx - rx, cy],
    ["A", rx, ry, 0, 0, 0, cx + rx, cy],
    ["A", rx, ry, 0, 0, 0, cx - rx, cy],
    ["z"],
  ]);
  const moonData = moon.array();

  // Fill the moon with isolines of a noise field: sample the field once over
  // the moon's bounding box, then extract the contours at a few thresholds.
  const moonNoiseScale = 0.015;
  const moonThresholds = [-0.4, 0.0, 0.4]; // range -1..1 so 0.0 is 50%.
  const moonCellSize = settings.lineWidth * 2;
  const moonField = NoiseField.sample(
    noise,
    new Point(moonCenter.x - radius, moonCenter.y - radius),
    radius * 2,
    radius * 2,
    moonCellSize,
    moonNoiseScale,
  );
  const isolines = new Isolines(moonField);
  const moonIsoPaths: PathBuilder[] = [];
  for (const threshold of moonThresholds) {
    for (const points of isolines.at(threshold)) {
      moonIsoPaths.push(new PathBuilder(points));
    }
  }
  // Cut the moonIsoPaths off at the moon, only keep those inside the moon
  const moonBoundary = moonBoundaryPath(moonCenter, radius);
  const moonCutPaths: PathBuilder[] = [];
  moonIsoPaths.forEach((path) => {
    cutPathAtMoon(path, moonBoundary, moonCenter, radius).forEach((piece) => {
      moonCutPaths.push(piece);
    });
  });

  // loop over the lines and find the ones that intersect with the moon
  // and create new lines that stop at the intersections
  const cutLines: PathBuilder[] = [];
  paths.forEach((path) => {
    // TODO: use the array instead. findPathIntersections doesn't work with the array that PathBuilder returns;
    const pathString = path.build();
    const vertices = path.points;

    const hits = findPathIntersections(pathString, moonData)
      .sort((a, b) => a.segment1 - b.segment1 || a.t1 - b.t1);

    // map converted segment index back to vertex index: vertex k -> segment k+1
    const cuts = hits.map((h) => ({
      segIndex: h.segment1 - 1, // vertex before the crossing edge
      point: new Point(h.x, h.y),
    }));

    let pieces: Point[][] = [];

    if (cuts.length === 0) {
      pieces = [vertices];
    } else if (cuts.length === 1) {
      const { segIndex, point } = cuts[0];
      // line either starts outside and ends inside, or vice versa.
      // assume you know which end is outside; if startVertex is outside:
      if (!inMoon(moonCenter, radius, vertices[0]) || rand.chance(0.1)) {
        pieces = [vertices.slice(0, segIndex + 1).concat(point)];
      } else {
        pieces = [[point].concat(vertices.slice(segIndex + 1))];
      }
    } else {
      const [a, b] = cuts; // sorted, a.segIndex <= b.segIndex
      pieces = [
        vertices.slice(0, a.segIndex + 1).concat([a.point]),
        [b.point].concat(vertices.slice(b.segIndex + 1)),
      ];
    }

    pieces.forEach((piece) => cutLines.push(new PathBuilder(piece)));
  });

  const moonGroup = canvas.group().id("moons")
    .stroke({
      width: settings.lineWidth,
      color: scheme.get("main"),
      linecap: "round",
      linejoin: "round",
    })
    .fill("none");

  moonCutPaths.forEach((path) => {
    moonGroup.path(path.build());
  });

  const cutLinesGroup = canvas.group().id("cut-lines")
    .stroke({
      width: settings.lineWidth,
      color: scheme.get("main"),
      linecap: "round",
      linejoin: "round",
    })
    .fill("none");

  cutLines.forEach((path) => {
    cutLinesGroup.path(path.build());
  });

  const borderLineGroup = canvas.group().id("border-line")
    .stroke({
      width: settings.lineWidth,
      color: scheme.get("main"),
      linecap: "round",
      linejoin: "round",
    })
    .fill("none");

  borderLineGroup.rect(drawing.width, drawing.height).x(0).y(0).radius(6);

  return drawing.svg();
}

Vormen(draw, defaultSettings);
