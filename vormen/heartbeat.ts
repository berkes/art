import { Drawing, PathBuilder, Point, Random, Settings, type SettingsData, StandardSize, Vormen } from "@berkes/vormen";

const defaultSettings = {};

export class SegmentPathBuilder extends PathBuilder {
  constructor(
    private segments: Segment[],
  ) {
    const points = [];
    if (segments.length > 0) {
      points.push(segments[0].from);
      for (const segment of segments) {
        points.push(segment.to);
      }
    }
    super(points);
  }

  override build(): string {
    const commands = [this.toPathCommand()];
    this.segments.forEach((segment, index) => {
      if (this.segments[index - 1]?.to.dist(segment.from) > 0.001) {
        console.log("Discontinuity at", index, this.segments[index - 1]?.to, segment.from);
        commands.push(`M ${segment.from.x} ${segment.from.y}`);
      }
      commands.push(segment.toPathCommand());

    });
    return commands.join(" ");
  }
  toPathCommand(): string {
    return `M ${this.start.x} ${this.start.y}`;
  }

  offset(distance: number): SegmentPathBuilder {
    return new SegmentPathBuilder(this.segments.map((segment) => segment.offset(distance)));
  }

  // distort(amount: number): SegmentPathBuilder {
  //   const distorted = this.segments.map((segment) => {
  //     const newFrom = segment.from.distort(amount);
  //     const newTo = segment.to.distort(amount);
  //     return new LineSegment(newFrom, newTo);
  //   });
  //   return new SegmentPathBuilder(this.segments.map((segment) => segment.distort(amount)));
  // }
}

abstract class Segment {
  abstract readonly from: Point;
  abstract readonly to: Point;

  /**
  * A copy of this segment offset by `distance`: positive offsets to the
  * visual right of the travel direction, negative to the left.
  */
  abstract offset(distance: number): Segment;

  /** The SVG path command for this segment, ending at `to`. */
  abstract toPathCommand(): string;
}

class _LineSegment extends Segment {
  constructor(
    readonly from: Point,
    readonly to: Point,
  ) {
    super();
  }

  override offset(distance: number): Segment {
    const deltaX = this.to.x - this.from.x;
    const deltaY = this.to.y - this.from.y;
    const length = Math.hypot(deltaX, deltaY);
    // Right normal of the travel direction in screen coordinates (y down).
    const normalX = -deltaY / length;
    const normalY = deltaX / length;
    return new _LineSegment(
      new Point(
        this.from.x + distance * normalX,
        this.from.y + distance * normalY,
      ),
      new Point(this.to.x + distance * normalX, this.to.y + distance * normalY),
    );
  }

  override toPathCommand(): string {
    return `L ${this.to.x} ${this.to.y}`;
  }
}

class _ArcSegment extends Segment {
  constructor(
    readonly from: Point,
    readonly to: Point,
    readonly center: Point,
    readonly radius: number,
    readonly sweep: 0 | 1,
  ) {
    super();
  }

  override offset(distance: number): Segment {
    // The center is to the right of travel when sweep=1, so a right offset
    // (distance>0) shrinks sweep=1 arcs and grows sweep=0 arcs. Endpoints
    // are projected radially, keeping the same angles and sweep.
    const newRadius = this.radius - distance * (this.sweep === 1 ? 1 : -1);
    const scaleFactor = newRadius / this.radius;
    return new _ArcSegment(
      new Point(
        this.center.x + (this.from.x - this.center.x) * scaleFactor,
        this.center.y + (this.from.y - this.center.y) * scaleFactor,
      ),
      new Point(
        this.center.x + (this.to.x - this.center.x) * scaleFactor,
        this.center.y + (this.to.y - this.center.y) * scaleFactor,
      ),
      this.center,
      newRadius,
      this.sweep,
    );
  }

  override toPathCommand(): string {
    return `A ${this.radius} ${this.radius} 0 0 ${this.sweep} ${this.to.x} ${this.to.y}`;
  }

  /**
  * The true geometric center of the arc drawn from `from` to `to` with the
  * given radius and sweep flag: it lies on the perpendicular bisector of
  * the chord, to the right of travel for sweep=1, to the left for sweep=0.
  */
  static centerOf(from: Point, to: Point, radius: number, sweep: 0 | 1): Point {
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    const deltaX = to.x - from.x;
    const deltaY = to.y - from.y;
    const chordLength = Math.hypot(deltaX, deltaY);
    const centerOffset = Math.sqrt(
      Math.max(radius * radius - (chordLength / 2) ** 2, 0),
    );
    const normalX = -deltaY / chordLength;
    const normalY = deltaX / chordLength;
    const sideFactor = sweep === 1 ? 1 : -1;
    return new Point(
      midX + sideFactor * centerOffset * normalX,
      midY + sideFactor * centerOffset * normalY,
    );
  }
}

class CubicBezierSegment extends Segment {
  constructor(
    readonly from: Point,
    readonly to: Point,
    readonly startControl: Point,
    readonly endControl: Point,
  ) {
    super();
  }

  override offset(distance: number): Segment {
    // Offset each point along the curve's normal at its end of the segment:
    // `from` and `startControl` along the start tangent (t=0), `endControl`
    // and `to` along the end tangent (t=1).
    const chordX = this.to.x - this.from.x;
    const chordY = this.to.y - this.from.y;
    const startNormal = CubicBezierSegment.rightNormal(
      this.startControl.x - this.from.x,
      this.startControl.y - this.from.y,
      chordX,
      chordY,
    );
    const endNormal = CubicBezierSegment.rightNormal(
      this.to.x - this.endControl.x,
      this.to.y - this.endControl.y,
      chordX,
      chordY,
    );
    return new CubicBezierSegment(
      new Point(
        this.from.x + distance * startNormal.x,
        this.from.y + distance * startNormal.y,
      ),
      new Point(
        this.to.x + distance * endNormal.x,
        this.to.y + distance * endNormal.y,
      ),
      new Point(
        this.startControl.x + distance * startNormal.x,
        this.startControl.y + distance * startNormal.y,
      ),
      new Point(
        this.endControl.x + distance * endNormal.x,
        this.endControl.y + distance * endNormal.y,
      ),
    );
  }

  /**
  * The right normal of a tangent in screen coordinates (y down), same
  * convention as LineSegment. Falls back to the right normal of
  * `fallbackX`/`fallbackY` when the tangent is degenerate, and to a zero
  * vector when both are.
  */
  private static rightNormal(
    tangentX: number,
    tangentY: number,
    fallbackX: number,
    fallbackY: number,
  ): { x: number; y: number } {
    let x = tangentX;
    let y = tangentY;
    let length = Math.hypot(x, y);
    if (length === 0) {
      x = fallbackX;
      y = fallbackY;
      length = Math.hypot(x, y);
    }
    if (length === 0) {
      return { x: 0, y: 0 };
    }
    return { x: -y / length, y: x / length };
  }

  override toPathCommand(): string {
    return `C ${this.startControl.x} ${this.startControl.y}, ${this.endControl.x} ${this.endControl.y}, ${this.to.x} ${this.to.y}`
  }
}

function draw(rawSettings: SettingsData): string {
  const _settings = Settings.parse(defaultSettings, rawSettings);

  const _rnd = new Random("123455");

  const drawing = new Drawing()
    .withStandardSize(StandardSize.A5)
    .withBackgroundColor("white")
    .withMargin(10);
  const canvas = drawing.build();

  const heart = new SegmentPathBuilder([
    new CubicBezierSegment(
      new Point(140, 20),
      new Point(20, 140),
      new Point(73, 20),
      new Point(20, 74),
    ),

    new CubicBezierSegment(
      new Point(20, 140),
      new Point(248, 443),
      new Point(20, 275),
      new Point(156, 310),
    ),

    new CubicBezierSegment(
      new Point(248, 443),
      new Point(477, 140),
      new Point(336, 310),
      new Point(477, 275),
    ),

    new CubicBezierSegment(
      new Point(477, 140),
      new Point(357, 20),
      new Point(477, 74),
      new Point(423, 20),
    ),

    new CubicBezierSegment(
      new Point(357, 20),
      new Point(248, 89),
      new Point(309, 20),
      new Point(267, 48),
    ),

    new CubicBezierSegment(
      new Point(248, 89),
      new Point(140, 20),
      new Point(229, 48),
      new Point(188, 20),
    ),
  ]);

  const heartCenter = new Point((477 + 20) / 2, (443 + 20) / 2);

  const translateX = drawing.width / 2 - heartCenter.x;
  const translateY = drawing.height / 2 - heartCenter.y;

  const colors = ["red", "orange", "yellow", "green", "blue", "indigo", "violet"];

  const offset = 9;

  const drawingG = canvas.group().transform({ scale: 0.5, translateX: translateX + 100, translateY: translateY });
  const rays = drawingG.group().id("layer-rays");
  // outwards
  for (let i = 1; i < 21; i++) {
    const sizedHeart = heart.offset(offset * i).build();
    rays.path(sizedHeart).fill("none").stroke({ color: colors[i % 7], width: 1 });
  }

  // inwards
  for (let i = 1; i < 41; i++) {
    const sizedHeart = heart.offset(-offset * i).build();
    rays.path(sizedHeart).fill("none").stroke({ color: colors[7 - i % 7], width: 1 });
  }

  const main = drawingG.group().id("layer-heart");
  main.path(heart.build()).fill("none").stroke({ color: "black", width: 1 });

  return drawing.svg();
}

Vormen(draw, defaultSettings);
