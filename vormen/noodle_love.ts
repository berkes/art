/**
* Noodle Love.
*
* A grid of round and cross tiles, rotated randomly, with a heart in the
* center.
*/
import {
  Drawing,
  Grid,
  Point,
  Random,
  Settings,
  type SettingsData,
  StandardSize,
  Vormen,
} from "@berkes/vormen";

import { G, type Element } from "@svgdotjs/svg.js"

const defaultSettings = {
  seed: "noodle-love",
  columns: 2,
  rows: 2,
  strokeWidth: 2,
};

enum Connector {
  P0,
  P1,
  P2,
  P3,
}

/**
* A segment is one tile-crossing of a line: a straight LineSegment or an
* ArcSegment. Each segment knows how to render itself (toPathCommand) and
* how to offset itself, so a whole line can be offset segment by segment.
*/
abstract class Segment {
  abstract readonly from: Point;
  abstract readonly to: Point;

  /**
  * A copy of this segment offset by `distance`: positive offsets to the
  * visual right of the travel direction, negative to the left.
  */
  abstract offset(distance: number): Segment;

  /**
   * A copy of this segment with the entire segment reversed: to, from, midpoints etc.
   */
  abstract reverse(): Segment;

  /** The SVG path command for this segment, ending at `to`. */
  abstract toPathCommand(): string;
}

class LineSegment extends Segment {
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
    return new LineSegment(
      new Point(
        this.from.x + distance * normalX,
        this.from.y + distance * normalY,
      ),
      new Point(this.to.x + distance * normalX, this.to.y + distance * normalY),
    );
  }

  override reverse(): Segment {
    return new LineSegment(this.to, this.from);
  }

  override toPathCommand(): string {
    return `L ${this.to.x} ${this.to.y}`;
  }
}

class ArcSegment extends Segment {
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
    return new ArcSegment(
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

  override reverse(): ArcSegment {
    return new ArcSegment(this.to, this.from, this.center, this.radius, this.sweep);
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

  /**
  * Round join at a vertex: an arc of radius |distance| around the vertex,
  * from previousEnd to nextStart. The sweep is chosen so the arc bulges to
  * the offset side, via the bisector of the two segment normals.
  */
  static roundJoin(
    vertex: Point,
    previousEnd: Point,
    nextStart: Point,
    distance: number,
  ): ArcSegment {
    const bisectorX = previousEnd.x + nextStart.x - 2 * vertex.x;
    const bisectorY = previousEnd.y + nextStart.y - 2 * vertex.y;
    const startAngle = Math.atan2(
      previousEnd.y - vertex.y,
      previousEnd.x - vertex.x,
    );
    const endAngle = Math.atan2(
      nextStart.y - vertex.y,
      nextStart.x - vertex.x,
    );
    const bisectorAngle = Math.atan2(bisectorY, bisectorX);
    const positiveAngle = (angle: number) =>
      ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const sweep =
      positiveAngle(bisectorAngle - startAngle) <=
          positiveAngle(endAngle - startAngle) ? 1 : 0;
    return new ArcSegment(
      previousEnd,
      nextStart,
      vertex,
      Math.abs(distance),
      sweep,
    );
  }
}

/**
* A NoodleLine is a chain of segments where each segment's `from` equals the
* previous segment's `to`. `layer` controls paint order: higher layers are
* drawn later and therefore appear on top of lower ones.
*/
class NoodleLine {
  constructor(
    public segments: Segment[],
    public layer: number = 0,
  ) {}

  get start(): Point {
    return this.segments[0].from;
  }

  get end(): Point {
    return this.segments[this.segments.length - 1].to;
  }

  /**
  * A copy of this line offset by `distance`: positive offsets to the visual
  * right of the travel direction, negative to the left. Segments are offset
  * individually and stitched with round joins at the vertices. Real
  * geometry, so it works for pen plotters, not just strokes.
  */
  offset(distance: number): NoodleLine {
    const offsetSegments = this.segments.map((segment) =>
      segment.offset(distance)
    );
    const result: Segment[] = [];
    for (let index = 0; index < offsetSegments.length; index++) {
      result.push(offsetSegments[index]);
      if (index + 1 < offsetSegments.length) {
        // Shared vertex of the original chain, and the two offset endpoints.
        const vertex = this.segments[index].to;
        const previousEnd = offsetSegments[index].to;
        const nextStart = offsetSegments[index + 1].from;
        if (previousEnd.dist(nextStart) > 1e-9) {
          result.push(
            ArcSegment.roundJoin(vertex, previousEnd, nextStart, distance),
          );
        }
      }
    }
    return new NoodleLine(result, this.layer);
  }

  reverse() {
    return new NoodleLine(this.segments.map((segment) => segment.reverse()).reverse(), this.layer);
  }

  toPathData(): string {
    const first = this.segments[0];
    return [
      `M ${first.from.x} ${first.from.y}`,
      ...this.segments.map((segment) => segment.toPathCommand()),
    ].join(" ");
  }
}

class NumberedPoint {
  private readonly RADIUS = 5;
  constructor(public readonly point: Point, public readonly number: number) {}

  toSvg(): Element {
    const group = new G();
    group.text(this.number.toString()).ax((this.point.x + this.RADIUS).toString()).ay((this.point.y - this.RADIUS).toString());
    group.circle(5).cx(this.point.x).cy(this.point.y).fill("red");
    return group;
  }
}

/**
* A tile is a shape that can be rotated. It has four points, p0, p1, p2, and p3,
* that are used to connect to other tiles.
*
* Origin, o, is top left, (0, 0)
* The tile is a square of size 2x2.
* Points are at the middle of the edges.
*
*  o ---- p0 -----*
*  |              |
*  |              |
* p3              p1
*  |              |
*  |              |
*  *----- p2 -----*
*
*  rotate 90 degrees clockwise:
*  o----- p3 -----*
*  |              |
*  |              |
* p2              p0
*  |              |
*  |              |
*  o ---- p1 -----*
*/
class Tile {
  private _rotation: 0 | 90 | 180 | 270 = 0;
  private _x;
  private _y;
  private _size;
  protected _halfSize;

  constructor(x: number, y: number, size: number) {
    this._x = x;
    this._y = y;
    this._size = size;
    this._halfSize = size / 2;
  }

  rotate(degrees: 0 | 90 | 180 | 270): Tile {
    this._rotation = degrees;
    return this;
  }

  connectors(): Connector[] {
    return [Connector.P0, Connector.P1, Connector.P2, Connector.P3];
  }

  pointAt(connector: Connector): Point {
    return this.edgePoint(this.rotatedEdge(connector));
  }

  connectorAt(point: Point): Connector | undefined {
    return this.connectors().find((connector) =>
      this.pointAt(connector).equals(point)
    );
  }

  /**
  * The connector this tile pairs with `from`: entering at `from` means
  * leaving at `exitConnector(from)`. This is the tile's track pairing.
  */
  exitConnector(_from: Connector): Connector {
    throw new Error("Method not implemented.");
  }

  connectsPointTo(from: Connector): Point {
    return this.pointAt(this.exitConnector(from));
  }

  /**
  * The shape of the track starting at `from`. Rendering to SVG path syntax
  * happens in `Segment.toPathCommand`, not here.
  */
  section(_from: Connector): Segment {
    throw new Error("Method not implemented.");
  }

  /**
  * World-edge midpoint: 0=top, 1=right, 2=bottom, 3=left.
  * Unrotated, local connector i sits on world edge i.
  */
  private edgePoint(edge: 0 | 1 | 2 | 3): Point {
    switch (edge) {
      case 0:
        return new Point(this._x + this._halfSize, this._y);
      case 1:
        return new Point(this._x + this._size, this._y + this._halfSize);
      case 2:
        return new Point(this._x + this._halfSize, this._y + this._size);
      case 3:
        return new Point(this._x, this._y + this._halfSize);
    }
  }

  /**
  * Rotating clockwise by `_rotation` moves local connector i onto world edge
  * (i + rotation/90) mod 4 — see the diagram above this class: at 90°,
  * p0 sits on the right edge, p1 on the bottom, p2 on the left, p3 on top.
  */
  private rotatedEdge(connector: Connector): 0 | 1 | 2 | 3 {
    return ((connector + this._rotation / 90) % 4) as 0 | 1 | 2 | 3;
  }
}

class RoundTile extends Tile {
  override exitConnector(from: Connector): Connector {
    switch (from) {
      case Connector.P0:
        return Connector.P1;
      case Connector.P1:
        return Connector.P0;
      case Connector.P2:
        return Connector.P3;
      case Connector.P3:
        return Connector.P2;
    }
  }

  override section(from: Connector): Segment {
    // Adjacent connectors form a quarter-circle elbow around the tile
    // center, radius = half the tile size. In screen coordinates (y down),
    // increasing connector index is clockwise, i.e. SVG sweep-flag 1.
    const to = this.exitConnector(from);
    const sweep = ((to - from + 4) % 4 === 1) ? 0 : 1;
    const fromPoint = this.pointAt(from);
    const toPoint = this.pointAt(to);
    return new ArcSegment(
      fromPoint,
      toPoint,
      ArcSegment.centerOf(fromPoint, toPoint, this._halfSize, sweep),
      this._halfSize,
      sweep,
    );
  }
}

class CrossTile extends Tile {
  override exitConnector(from: Connector): Connector {
    switch (from) {
      case Connector.P0:
        return Connector.P2;
      case Connector.P1:
        return Connector.P3;
      case Connector.P2:
        return Connector.P0;
      case Connector.P3:
        return Connector.P1;
    }
  }

  override section(from: Connector): Segment {
    return new LineSegment(this.pointAt(from), this.connectsPointTo(from));
  }
}

function draw(rawSettings: SettingsData): string {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const drawing = new Drawing()
    .withStandardSize(StandardSize.A4)
    .withMargin(20)
    .withBackgroundColor("#fff");

  const canvas = drawing.build();

  const grid = new Grid()
    .withSize(drawing.width, drawing.height)
    .withCols(settings.columns)
    .withRows(settings.rows)
    .withSquareCells();

  // canvas.add(grid.toSvg({}));

  const rand = new Random(settings.seed);

  const lines: NoodleLine[] = [];
  const tiles: Tile[] = [];

  grid.cells().forEach((cell) => {
    const tile = rand.pick([
      new RoundTile(cell.x, cell.y, cell.width).rotate(0),
      new CrossTile(cell.x, cell.y, cell.width).rotate(0),
    ]);
    tiles.push(tile);
  });

  // Each tile has two tracks, pairing its four connectors (round: P0-P1 and
  // P2-P3, cross: P0-P2 and P1-P3). Tracks of neighbouring tiles meet at
  // shared edge points, so the whole grid decomposes into disjoint lines.
  // We walk every line in both directions until both ends hit the boundary.
  const usedTracks = new Set<string>();
  const trackKey = (tileIndex: number, connector: Connector) =>
    `${tileIndex}:${connector}`;

  const markTrackUsed = (tileIndex: number, entry: Connector) => {
    const tile = tiles[tileIndex];
    usedTracks.add(trackKey(tileIndex, entry));
    usedTracks.add(
      trackKey(tileIndex, tile.connectorAt(tile.connectsPointTo(entry))!),
    );
  };

  // Find a tile that touches `point` with a track we have not walked yet.
  const findHop = (
    point: Point,
  ): { tileIndex: number; entry: Connector } | undefined => {
    for (let tileIndex = 0; tileIndex < tiles.length; tileIndex++) {
      const entry = tiles[tileIndex].connectorAt(point);
      if (entry !== undefined && !usedTracks.has(trackKey(tileIndex, entry))) {
        return { tileIndex, entry };
      }
    }
    return undefined;
  };

  const walkLine = (
    startTileIndex: number,
    startConnector: Connector,
  ): Segment[] => {
    const line: Segment[] = [tiles[startTileIndex].section(startConnector)];
    markTrackUsed(startTileIndex, startConnector);

    // Extend the tail, then the head, until neither end connects further.
    // Consecutive segments share an endpoint, so the line stays continuous.
    for (;;) {
      const hop = findHop(line[line.length - 1].to);
      if (!hop) break;
      const segment = tiles[hop.tileIndex].section(hop.entry);
      markTrackUsed(hop.tileIndex, hop.entry);
      line.push(segment);
    }
    for (;;) {
      const hop = findHop(line[0].from);
      if (!hop) break;
      const tile = tiles[hop.tileIndex];
      // The tile is entered at hop.entry, but the segment must END at the
      // current head, so take the track from its far end:
      // section(exit) runs from the far end to pointAt(hop.entry).
      const segment = tile.section(tile.exitConnector(hop.entry));
      markTrackUsed(hop.tileIndex, hop.entry);
      line.unshift(segment);
    }
    return line;
  };

  for (let tileIndex = 0; tileIndex < tiles.length; tileIndex++) {
    for (const connector of tiles[tileIndex].connectors()) {
      if (!usedTracks.has(trackKey(tileIndex, connector))) {
        lines.push(new NoodleLine(walkLine(tileIndex, connector)));
      }
    }
  }

  // SVG paints in document order: draw lower layers first so that higher
  // lines overlay them.
  lines.sort((lineA, lineB) => lineA.layer - lineB.layer);
  const OFFSET = grid.cellWidth / 4;
  lines.forEach((line, i) => {
    const id = (i + 1) * 1000;
    const inner = line.offset(-OFFSET);
    const outer = line.offset(OFFSET);
    const segments = [
       ...inner.segments,
       new LineSegment(inner.end, outer.end),
       ...outer.reverse().segments,
       new LineSegment(outer.start, inner.start),
    ];
    const shape = new NoodleLine(segments, line.layer + 1);
    canvas.path(shape.toPathData()).fill("grey").stroke({ color: "orange", width: 1 });

    segments.forEach((segment, i) => {
      canvas.add(new NumberedPoint(segment.from, id + i).toSvg())
    });
//     canvas.add(new NumberedPoint(inner.start, id + 1).toSvg());
//     canvas.add(new NumberedPoint(inner.end, id + 2).toSvg())
//
//     canvas.add(new NumberedPoint(outer.start, id + 11).toSvg());
//     canvas.add(new NumberedPoint(outer.end, id + 12).toSvg());

    // canvas.path(inner.toPathData()).fill("none").stroke({ color: "green", width: settings.strokeWidth });
    // canvas.path(outer.toPathData()).fill("none").stroke({ color: "blue", width: settings.strokeWidth });
  });
  lines.forEach((line) => {
    // canvas.path(line.toPathData()).fill("none").stroke({ color: "black", width: settings.strokeWidth });
  });
  return drawing.svg();
}

Vormen(draw, defaultSettings);
