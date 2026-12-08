import {
  constrain,
  type DrawFunction,
  Drawing,
  Noise,
  Point,
  Settings,
  type SettingsData,
  StandardSize,
  Vector,
  Vormen,
} from "@berkes/vormen";

class BodyPart {
  public center: Point;
  public radius: number;
  public direction: Vector;

  constructor(center: Point, radius: number, direction: Vector) {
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

  next(nextRadius: number, nextDirection: Vector, distance: number): BodyPart {
    const nextCenter = this.center.add(this.direction.scale(distance));
    return new BodyPart(nextCenter, nextRadius, nextDirection);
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

class Snake {
  public bodyParts: BodyPart[];

  constructor(bodyParts: BodyPart[]) {
    this.bodyParts = bodyParts;
  }

  /**
   * Build a snake of `count` body parts starting at `start`, growing with
   * random direction changes, constrained to the canvas bounds.
   */
  static build(
    start: BodyPart,
    count: number,
    radius: number,
    distance: number,
    noise: Noise,
    maxWidth: number,
    maxHeight: number,
  ): Snake {
    const bodies: BodyPart[] = [start];
    for (let i = 0; i < count; i++) {
      const previousBody = bodies[i];
      const newDirection = previousBody.direction.rotate(
        noise.get(previousBody.center.x, i) * Math.PI / 4,
        //rand.between(-Math.PI / 4, Math.PI / 4),
      );
      const nextBody = bodies[i].next(radius, newDirection, distance);
      nextBody.center = new Point(
        constrain(nextBody.center.x, nextBody.radius, maxWidth - nextBody.radius),
        constrain(nextBody.center.y, nextBody.radius, maxHeight - nextBody.radius),
      );
      bodies.push(nextBody);
    }
    return new Snake(bodies);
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
}

const defaultSettings = {
  seed: "123",
  line_width: 2,
  distance: 40,
  radius: 20,
  color_bg: "#800020",
  color_primary: "#969690",
  color_primary_l: "#FFF9F2",
  color_secondary: "#D45060",
};

const draw: DrawFunction = (rawSettings: SettingsData): string => {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const drawing = new Drawing()
    .withStandardSize(StandardSize.A4)
    .withMargin(20);

  const canvas = drawing.build();

  const noise = new Noise(settings.seed);

  const snake = Snake.build(
    new BodyPart(
      new Point(drawing.center.x, drawing.center.y),
      settings.radius,
      new Vector(1, 0),
    ),
    180,
    settings.radius,
    settings.distance,
    noise,
    drawing.width,
    drawing.height,
  );

  //const boundary = snake.boundary();
  snake.bodyParts.map((bp) => {
    canvas.circle(bp.radius * 2).center(bp.center.x, bp.center.y).fill("none").stroke({ width: settings.line_width, color: settings.color_primary });
  });

//   const pointsAttr = boundary.map((p) => `${p.x},${p.y}`).join(" ");
//   canvas.polygon(pointsAttr)
//     .fill("none")
//     .stroke({ width: settings.line_width, color: settings.color_primary });
//
   return drawing.svg();
};

Vormen(draw, defaultSettings);
