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

const defaultSettings = {
  seed: "noodle-love",
  columns: 10,
  rows: 13,
  strokeWidth: 2,
};

enum Connector {
  P0,
  P1,
  P2,
  P3,
}

/**
* A segment is one tile-crossing of a line: a straight line or an arc.
*
* Segments are kept as data, not as SVG path strings, so lines can be
* measured, re-styled or re-ordered (e.g. for depth) before rendering.
*/
type Segment =
  | { kind: "line"; from: Point; to: Point }
  | { kind: "arc"; from: Point; to: Point; radius: number; sweep: 0 | 1 };

function segmentCommand(segment: Segment): string {
  return segment.kind === "line"
    ? `L ${segment.to.x} ${segment.to.y}`
    : `A ${segment.radius} ${segment.radius} 0 0 ${segment.sweep} ${segment.to.x} ${segment.to.y}`;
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

  toPathData(): string {
    const first = this.segments[0];
    return [
      `M ${first.from.x} ${first.from.y}`,
      ...this.segments.map(segmentCommand),
    ].join(" ");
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
    switch (connector) {
      case Connector.P0:
        return this.p0;
      case Connector.P1:
        return this.p1;
      case Connector.P2:
        return this.p2;
      case Connector.P3:
        return this.p3;
    }
  }

  connectorAt(point: Point): Connector | undefined {
    return this.connectors().find((c) => this.pointAt(c).equals(point));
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
  * The shape of the track starting at `from`, as data. Rendering to SVG
  * path syntax happens in `segmentCommand`, not here.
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

  get p0(): Point {
    return this.edgePoint(this.rotatedEdge(Connector.P0));
  }

  get p1(): Point {
    return this.edgePoint(this.rotatedEdge(Connector.P1));
  }

  get p2(): Point {
    return this.edgePoint(this.rotatedEdge(Connector.P2));
  }

  get p3(): Point {
    return this.edgePoint(this.rotatedEdge(Connector.P3));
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
    return {
      kind: "arc",
      from: this.pointAt(from),
      to: this.pointAt(to),
      radius: this._halfSize,
      sweep,
    };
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
    return {
      kind: "line",
      from: this.pointAt(from),
      to: this.connectsPointTo(from),
    };
  }
}

function draw(rawSettings: SettingsData): string {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const drawing = new Drawing()
    .withStandardSize(StandardSize.A4)
    .withMargin(20)
    .withBackgroundColor("#fff");

  const canvas = drawing.build();
  console.log([drawing.outerHeight, drawing.outerWidth], [drawing.height, drawing.width]);

  const grid = new Grid()
    .withSize(drawing.width, drawing.height)
    .withCols(settings.columns)
    .withRows(settings.rows)
    .withSquareCells();

  canvas.add(grid.toSvg({}));

  const rand = new Random(settings.seed);

  const lines: NoodleLine[] = [];
  const tiles: Tile[] = [];

  grid.cells().forEach((cell) => {
    const tile = rand.pick([
      new RoundTile(cell.x, cell.y, cell.width).rotate(rand.pick([0, 90, 180, 270])),
      new CrossTile(cell.x, cell.y, cell.width).rotate(rand.pick([0, 90, 180, 270])),
    ]);
    tiles.push(tile);
  });

  // Each tile has two tracks, pairing its four connectors (round: P0-P1 and
  // P2-P3, cross: P0-P2 and P1-P3). Tracks of neighbouring tiles meet at
  // shared edge points, so the whole grid decomposes into disjoint lines.
  // We walk every line in both directions until both ends hit the boundary.
  const usedTracks = new Set<string>();
  const trackKey = (ti: number, c: Connector) => `${ti}:${c}`;

  const markTrackUsed = (ti: number, entry: Connector) => {
    const tile = tiles[ti];
    usedTracks.add(trackKey(ti, entry));
    usedTracks.add(trackKey(ti, tile.connectorAt(tile.connectsPointTo(entry))!));
  };

  // Find a tile that touches `point` with a track we have not walked yet.
  const findHop = (point: Point): { ti: number; entry: Connector } | undefined => {
    for (let ti = 0; ti < tiles.length; ti++) {
      const entry = tiles[ti].connectorAt(point);
      if (entry !== undefined && !usedTracks.has(trackKey(ti, entry))) {
        return { ti, entry };
      }
    }
    return undefined;
  };

  const walkLine = (startTi: number, startC: Connector): Segment[] => {
    const line: Segment[] = [tiles[startTi].section(startC)];
    markTrackUsed(startTi, startC);

    // Extend the tail, then the head, until neither end connects further.
    // Consecutive segments share an endpoint, so the line stays continuous.
    for (;;) {
      const hop = findHop(line[line.length - 1].to);
      if (!hop) break;
      const seg = tiles[hop.ti].section(hop.entry);
      markTrackUsed(hop.ti, hop.entry);
      line.push(seg);
    }
    for (;;) {
      const hop = findHop(line[0].from);
      if (!hop) break;
      const tile = tiles[hop.ti];
      // The tile is entered at hop.entry, but the segment must END at the
      // current head, so take the track from its far end:
      // section(exit) runs from the far end to pointAt(hop.entry).
      const seg = tile.section(tile.exitConnector(hop.entry));
      markTrackUsed(hop.ti, hop.entry);
      line.unshift(seg);
    }
    return line;
  };

  for (let ti = 0; ti < tiles.length; ti++) {
    for (const c of tiles[ti].connectors()) {
      if (!usedTracks.has(trackKey(ti, c))) {
        lines.push(new NoodleLine(walkLine(ti, c)));
      }
    }
  }

  // SVG paints in document order: draw lower layers first so that higher
  // lines overlay them.
  lines.sort((a, b) => a.layer - b.layer);
  lines.forEach((line) => {
    canvas.path(line.toPathData()).fill("none").stroke({ color: "black", width: 2 });
  });
  return drawing.svg();
}

Vormen(draw, defaultSettings);
