import {
  type DrawFunction,
  Drawing,
  HobbyPathBuilder,
  loadPalette,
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
import { type Box, Path } from "@svgdotjs/svg.js";
import { hilbertSort } from "../../vormen-lib/src/path/hilbert_sort.ts";

const LOOP_PROTECT = 1000;

class _BodyPart {
  public center: Point;
  public radius: number;
  public direction: Vector;

  constructor(
    center: Point,
    radius: number,
    direction: Vector = new Vector(0, 0),
  ) {
    this.center = center;
    this.radius = radius;
    this.direction = direction;
  }

  get pointA(): Point {
    return this.bodyPoints()[0];
  }

  get pointB(): Point {
    return this.bodyPoints()[1];
  }

  // Two points, on the circle, perpendicular to the direction
  private bodyPoints(): Point[] {
    return [
      this.center.add(this.direction.rotate(Math.PI / 2).scale(this.radius)),
      this.center.add(this.direction.rotate(-Math.PI / 2).scale(this.radius)),
    ];
  }

  /** True when `point` lies strictly inside this circle. */
  contains(point: Point): boolean {
    return point.dist(this.center) < this.radius;
  }

  /** Sample `samples` points evenly around this circle's circumference. */
  boundaryPoints(samples: number): Point[] {
    const points: Point[] = [];
    for (let j = 0; j < samples; j++) {
      const angle = (j / samples) * Math.PI * 2;
      points.push(
        new Point(
          this.center.x + Math.cos(angle) * this.radius,
          this.center.y + Math.sin(angle) * this.radius,
        ),
      );
    }
    return points;
  }
}

class _Snake {
  public bodyParts: _BodyPart[];

  constructor(bodyParts: _BodyPart[]) {
    this.bodyParts = bodyParts;
  }

  /** True when `point` lies inside any body part except the one at `excludeIndex`. */
  private containsExcept(point: Point, excludeIndex: number): boolean {
    return this.bodyParts.some(
      (bp, k) => k !== excludeIndex && bp.contains(point),
    );
  }

  /**
   * Outer boundary of the union of all body-part circles.
   * Samples every circle, keeps only points not inside another part.
   * Points are split into "upper" and "lower" relative to each part's
   * direction, then chained forward (upper) and backward (lower) along
   * the snake's spine so the polygon traces the true outline.
   */
  boundary(samplesPerCircle = 72): Point[] {
    const upper: { idx: number; angle: number; p: Point }[] = [];
    const lower: { idx: number; angle: number; p: Point }[] = [];

    for (let i = 0; i < this.bodyParts.length; i++) {
      const part = this.bodyParts[i];
      const dirAngle = Math.atan2(part.direction.y, part.direction.x);
      for (const p of part.boundaryPoints(samplesPerCircle)) {
        if (this.containsExcept(p, i)) continue;
        // Angle of p relative to the part's direction
        const rel = Math.atan2(p.y - part.center.y, p.x - part.center.x) -
          dirAngle;
        const normalized = ((rel % (2 * Math.PI)) + 2 * Math.PI) %
          (2 * Math.PI);
        const entry = { idx: i, angle: normalized, p };
        if (normalized < Math.PI) {
          upper.push(entry);
        } else {
          lower.push(entry);
        }
      }
    }

    upper.sort((a, b) => a.idx - b.idx || a.angle - b.angle);
    lower.sort((a, b) => b.idx - a.idx || a.angle - b.angle);

    return [...upper.map((e) => e.p), ...lower.map((e) => e.p)];
  }

  /**
   * Walks over a side and returns all points on that side,
   * but skips points that are inside of other circles.
   * This avoids "wrinkling"
   */
  skinPoints(side: "A" | "B"): Point[] {
    return this.bodyParts
      .map((part) => side === "A" ? part.pointA : part.pointB)
      .filter((point) => (!this.containsExcept(point, 0)));
  }
}

const defaultSettings = {
  seed: "123",
  lineWidth: 30,
  strokeWidth: 1,
  length: 20,
  stepLength: 20,
  palette: "Velours",
  filename: "saves/curro-${settings.seed}.svg",
};

const draw: DrawFunction = async (
  rawSettings: SettingsData,
): Promise<string> => {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const scheme = new Scheme(await loadPalette(settings.palette), {
    bg: "Burgundy",
    main: "LightGrey",
    support: "White",
    highlight: "LightRed",
  });

  const drawing = new Drawing()
    .withStandardSize(StandardSize.A4)
    .withBackgroundColor(scheme.get("bg"))
    .withMargin(20);

  const canvas = drawing.build();
  canvas.fill("none").stroke({
    color: scheme.get("main"),
    width: settings.strokeWidth,
    dasharray: "none",
  });

  const rand = new Random(settings.seed);

  const joints: Point[] = [];

  // CirclePacking
  for (let i = 0; i < settings.length; i++) {
    joints.push(
      rand.point({
        x: settings.lineWidth,
        y: settings.lineWidth,
        width: drawing.width - (2 * settings.lineWidth),
        height: drawing.height - (2 * settings.lineWidth),
      }),
    );
  }

  // joints.forEach((joint) => {
  //   canvas.circle(joint.radius * 2).cx(joint.center.x).cy(joint.center.y);
  // });

  const sortedCenters = hilbertSort(joints);
  // sortedCenters.forEach((center, i) => {
  //   canvas.text(`${i}`).ax(center.x.toString()).ay(center.y.toString());
  // });

  let flow = new HobbyPathBuilder(sortedCenters).withClosed(true);
  let path = new Path().plot(flow.build());
  let bbox = path.bbox();

  const fits = (bbox: Box): boolean => {
    return (bbox.x > 0 && bbox.y > 0 && bbox.x + bbox.width < drawing.width &&
      bbox.y + bbox.height < drawing.height);
  };

  // Adjust points inwards until the hobby curve fits in the bbox.
  let loops = 0;
  while (!fits(bbox)) {
    if (loops > LOOP_PROTECT) {
      console.error("Loop protection triggered");
      break;
    }
    loops++;

    if (bbox.x < 0) {
      const leftMost = sortedCenters.slice().sort((a, b) => a.x - b.x)[0];
      const idx = sortedCenters.indexOf(leftMost);

      sortedCenters[idx] = leftMost.add(new Vector(10, 0));
    }

    if (bbox.y < 0) {
      const topMost = sortedCenters.slice().sort((a, b) => a.y - b.y)[0];
      const idx = sortedCenters.indexOf(topMost);

      sortedCenters[idx] = topMost.add(new Vector(0, 10));
    }

    if (bbox.x + bbox.width > drawing.width) {
      const rightMost = sortedCenters.slice().sort((a, b) => b.x - a.x)[0];
      const idx = sortedCenters.indexOf(rightMost);

      sortedCenters[idx] = rightMost.add(new Vector(-10, 0));
    }

    if (bbox.y + bbox.height > drawing.height) {
      const bottomMost = sortedCenters.slice().sort((a, b) => b.y - a.y)[0];
      const idx = sortedCenters.indexOf(bottomMost);

      sortedCenters[idx] = bottomMost.add(new Vector(0, -10));
    }

    flow = new HobbyPathBuilder(sortedCenters).withClosed(true);
    path = new Path().plot(flow.build());
    bbox = path.bbox();
  }

  const edges: Array<Array<Point>> = [[],[]];
  for (let l = settings.stepLength; l < path.length(); l += settings.stepLength) {
    const prev = path.pointAt(l - settings.stepLength);
    const thisPoint = path.pointAt(l);

    const tangent = new Vector(thisPoint.x - prev.x, thisPoint.y - prev.y);
    const normal = tangent.rotate(90).normalized.scale(settings.lineWidth);

    const center = new Point(thisPoint.x, thisPoint.y);
    const edgeA = center.add(normal);
    const edgeB = center.add(normal.scale(-1));
    edges[0].push(edgeA);
    edges[1].push(edgeB);
  }

  edges.values().forEach((edge) => {
     const path = new HobbyPathBuilder(edge).withClosed(true);
     canvas.path(path.build());
  });

  return drawing.svg();
};

Vormen(draw, defaultSettings);
