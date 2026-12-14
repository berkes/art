import {
  Drawing,
  loadPalette,
  MetadataBuilder,
  Noise,
  type PathArray,
  PathBuilder,
  type PathSegment,
  Point,
  Random,
  Scheme,
  Settings,
  type SettingsData,
  StandardSize,
  Vector,
  Vormen,
} from "@berkes/vormen";
import findPathIntersections from "path-intersection";

/** The moon: a circle, kept as center + radius for point tests and as an SVG
 * path outline for intersection tests. */
type Moon = {
  center: Point;
  radius: number;
  outline: PathArray;
};

type Star = {
  center: Point;
}

function makeMoon(center: Point, radius: number): Moon {
  const cx = center.x;
  const cy = center.y;
  return {
    center,
    radius,
    // Two half-circle arcs make the full outline.
    outline: [
      ["M", cx - radius, cy],
      ["A", radius, radius, 0, 0, 0, cx + radius, cy],
      ["A", radius, radius, 0, 0, 0, cx - radius, cy],
      ["Z"],
    ],
  };
}

function inMoon(moon: Moon, point: Point): boolean {
  return moon.center.dist(point) < moon.radius;
}

/** A point where a flow line crosses the moon's outline. */
type Crossing = {
  /** Index of the line vertex where the crossed edge starts:
   * the edge runs from `line[edge]` to `line[edge + 1]`. */
  edge: number;
  point: Point;
};

/** A polyline as an SVG path array: `M p0 L p1 L p2 ...`.
 * path-intersection numbers the segments of such a path by component index,
 * so segment k is the edge from vertex k-1 to vertex k. */
function polylinePath(points: Point[]): PathArray {
  return [
    ["M", points[0]!.x, points[0]!.y],
    ...points.slice(1).map((p): PathSegment => ["L", p.x, p.y]),
  ];
}

/** All crossings of a flow line with the moon's outline, ordered along the line. */
function moonCrossings(line: Point[], moonOutline: PathArray): Crossing[] {
  return findPathIntersections(polylinePath(line), moonOutline)
    .sort((a, b) => a.segment1 - b.segment1 || a.t1 - b.t1)
    .map((hit) => ({ edge: hit.segment1 - 1, point: new Point(hit.x, hit.y) }));
}

/** Split a line into the pieces between consecutive crossings, including the
 * pieces from each end of the line up to the first/last crossing. */
function splitAtCrossings(line: Point[], crossings: Crossing[]): Point[][] {
  const pieces: Point[][] = [];
  let piece: Point[] = [];
  let start = 0;
  crossings.forEach(({ edge, point }) => {
    pieces.push(piece.concat(line.slice(start, edge + 1), [point]));
    piece = [point];
    start = edge + 1;
  });
  pieces.push(piece.concat(line.slice(start)));
  // Drop degenerate pieces that consist of a single crossing point.
  return pieces.filter((piece) => piece.length > 1);
}

/**
 * Sort pieces into those inside and those outside the moon. Each piece runs
 * between two crossings (or an endpoint and a crossing), so it lies entirely
 * on one side of the moon: its middle vertex decides.
 */
function groupByMoonSide(
  pieces: Point[][],
  moon: Moon,
): { insideMoon: Point[][]; outsideMoon: Point[][] } {
  const insideMoon: Point[][] = [];
  const outsideMoon: Point[][] = [];
  pieces.forEach((piece) => {
    const middle = piece[Math.floor(piece.length / 2)]!;
    (inMoon(moon, middle) ? insideMoon : outsideMoon).push(piece);
  });
  return { insideMoon, outsideMoon };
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

/** Everything needed to walk a flow line over the canvas. */
type Flow = {
  noise: Noise;
  scale: number;
  eps: number;
  stepLength: number;
  maxSteps: number;
  width: number;
  height: number;
};
type WalkState = { turning: number };

/** Walk a flow line from `seed` in direction `sign` (+1 or -1) until it leaves
 * the canvas or the flow dies. Returns the walked points, excluding the seed. */
function walkFlowLine(
  flow: Flow,
  seed: Point,
  sign: 1 | -1,
  state: WalkState,
): Point[] {
  const LOOPS_AT_ANGLE = 2 * Math.PI;
  const points: Point[] = [];
  let current = seed;
  let prevAngle: number | null = null;

  for (let i = 0; i < flow.maxSteps; i++) {
    const dir = flowDirection(flow.noise, current, flow.scale, flow.eps);
    if (dir === null) break;

    if (prevAngle !== null) {
      // Wrap the delta into (-π, π] so a turn across the ±π boundary
      // (e.g. 3.1 → -3.1) counts as a small turn, not a huge jump.
      const delta = Math.atan2(
        Math.sin(dir.angle - prevAngle),
        Math.cos(dir.angle - prevAngle),
      );
      state.turning += sign * delta;
      if (Math.abs(state.turning) > LOOPS_AT_ANGLE) break;
    }
    prevAngle = dir.angle;

    const next = current.add(dir.scale(flow.stepLength * sign));
    if (
      next.x < 0 || next.x > flow.width || next.y < 0 || next.y > flow.height
    ) break;

    points.push(next);
    current = next;
  }
  return points;
}

/** One flow line per seed: walk in both directions and join at the seed, so
 * the line runs continuously from one end to the other. */
function flowLineThrough(flow: Flow, seed: Point): PathBuilder {
  const state: WalkState = { turning: 0 };
  const backwards = walkFlowLine(flow, seed, -1, state).reverse();
  const forwards = walkFlowLine(flow, seed, 1, state);
  return new PathBuilder([...backwards, seed, ...forwards]);
}

const defaultSettings = {
  seed: 776899, //538852 is one with both curls and narrow bands
  filename: "saves/flow_field-${settings.seed}.svg",
  lineWidth: 2,
  scheme: "SilverCharcoal",
};

async function draw(rawSettings: SettingsData): Promise<string> {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const palette = await loadPalette(settings.scheme);
  const scheme = new Scheme(palette, { bg: "coal", main: "silver" });

  const metadata = new MetadataBuilder()
    .title("Moon Whisps")
    .description("The moon, behind whisps of clouds")
    .author("Bèr Kessels")
    .copyright("Copyright 2026 Bèr Kessels")
    .date(new Date())
    .url("https://github.com/berkes/art/vormen/")
    .license("https://creativecommons.org/licenses/by/4.0/")
    .keywords(["moon", "noise", "generative", "plotter", "flowfield"])
    .settings(settings.asRecord()) // store the seed and other settings as JSON
    .build();

  const drawing = new Drawing()
    .withMargin(60)
    .withStandardSize(StandardSize.A4)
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
    width: drawing.width - radius * 2,
    height: drawing.height - radius * 2,
  });



  for (let offset = -w; offset < w; offset += pitchAcross) {
    const seed = moonCenter.add(dirNormal.scale(offset));
    if (
      seed.x < 0 || seed.x > drawing.width || seed.y < 0 ||
      seed.y > drawing.height
    ) continue;
    seeds.push(seed);
  }

  // With 1080 px, 0.0005 is a good approx, with 560px 0.002 a good one.
  const flowfieldScale = 0.6 / Math.min(drawing.width, drawing.height);
  const flow: Flow = {
    noise,
    scale: flowfieldScale,
    eps: 5,
    stepLength: settings.lineWidth,
    maxSteps: 1000 / settings.lineWidth, // Max thousand units long
    width: drawing.width,
    height: drawing.height,
  };

  const paths: PathBuilder[] = seeds.map((seed) => flowLineThrough(flow, seed));

  const moon = makeMoon(moonCenter, radius);

  // Cut every line at the moon's outline; keep the pieces outside the moon.
  const cutLines: PathBuilder[] = [];
  paths.forEach((path) => {
    const crossings = moonCrossings(path.points, moon.outline);
    const pieces = splitAtCrossings(path.points, crossings);
    const { outsideMoon, insideMoon } = groupByMoonSide(pieces, moon);

    outsideMoon.filter((_) => rand.chance(0.3)).forEach((piece) =>
      cutLines.push(new PathBuilder(piece))
    );
    insideMoon.filter((_) => rand.chance(0.7)).forEach((piece) =>
      cutLines.push(new PathBuilder(piece))
    );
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


  const stars: Star[] = [];

  // Collect all points for easier looping.
  // If becomes unperformant, probably stored best in a hashmap or quadtree
  const allPoints: Point[] = cutLines.flatMap((line) => line.points);

  // Band at which stars appear
  const starBand = { min: drawing.width / 8, max: drawing.width / 4 };

  for(let x = 0; x < drawing.width; x += 10) {
    for(let y = 0; y < drawing.height; y += 10) {
      const cell = new Point(x, y);
      const closest: Point = allPoints.reduce((closest, point) => {
        const dist = point.dist(cell);
        if (dist < closest.dist(cell)) {
          return point;
        }
        return closest;
      }, allPoints[0]);

      const dist = closest.dist(cell);
      if (dist > starBand.min && dist < starBand.max) {
        if (rand.chance(0.1)) {
          // rand offset to avoid blocky grid
          const center = rand.point({ x: cell.x, y: cell.y, width: 10, height: 10 });
          stars.push({ center });
        }
      }
    }
  }

  const starGroup = canvas.group().id("star");
  stars.forEach((star) => {
    starGroup.circle(settings.lineWidth).x(star.center.x).y(star.center.y).fill("none").stroke({
      width: settings.lineWidth,
      color: scheme.get("main"),
    });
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
