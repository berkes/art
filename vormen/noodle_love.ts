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
import { config } from "svgdom";

const defaultSettings = {
  seed: "noodle-love",
  columns: 3,
  rows: 3,
};

class LinePathData {
  private _start: Point;
  private _end: Point;

  constructor(start: Point, end: Point) {
    this._start = start;
    this._end = end;
  }

  build(): string {
    return `M ${this._start.x} ${this._start.y} L ${this._end.x} ${this._end.y}`;
  }
}

enum Connector {
  P0,
  P1,
  P2,
  P3,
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
  private _halfSize;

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

  pathSection(from: Connector): Point[] {
    throw new Error("Method not implemented.");
  }

  connectsPointTo(from: Connector): Point {
    throw new Error("Method not implemented.");
  }

  get p0(): Point {
    return new Point(this._x + this._halfSize, this._y);
  }

  get p1(): Point {
    return new Point(this._x + this._size, this._y + this._halfSize);
  }

  get p2(): Point {
    return new Point(this._x + this._halfSize, this._y + this._size);
  }

  get p3(): Point {
    return new Point(this._x, this._y + this._halfSize);
  }
}

class RoundTile extends Tile {
  override pathSection(from: Connector): Point[] {
    // return [
    //   `M ${this.p0.x} ${this.p0.y} A 1 1 0 0 0 ${this.p1.x} ${this.p1.y}`,
    //   `M ${this.p2.x} ${this.p2.y} A 1 1 0 0 0 ${this.p3.x} ${this.p3.y}`
    // ]
    switch (from) {
      case Connector.P0:
      return [
        this.p0, this.p1
      ]
      case Connector.P1:
      return [
        this.p1, this.p0
      ]
      case Connector.P2:
      return [
        this.p2, this.p3
      ]
      case Connector.P3:
      return [
        this.p3, this.p2
      ]
    }
  }

  override connectsPointTo(begin: Connector): Point {
    switch (begin) {
      case Connector.P0:
      return this.p1;
      case Connector.P1:
      return this.p0;
      case Connector.P2:
      return this.p3;
      case Connector.P3:
      return this.p2;
    }
  }
}

class CrossTile extends Tile {
  override pathSection(from: Connector): Point[] {
    // return [
    //   `M ${this.p0.x} ${this.p0.y} L ${this.p2.x} ${this.p2.y}`,
    //   `M ${this.p1.x} ${this.p1.y} L ${this.p3.x} ${this.p3.y}`
    // ]
    //
    switch (from) {
      case Connector.P0:
      return [
        this.p0, this.p2
      ]
      case Connector.P1:
      return [
        this.p1, this.p3
      ]
      case Connector.P2:
      return [
        this.p2, this.p0
      ]
      case Connector.P3:
      return [
        this.p3, this.p1
      ]
    }
  }

  override connectsPointTo(begin: Connector): Point {
    switch (begin) {
      case Connector.P0:
      return this.p2;
      case Connector.P1:
      return this.p3;
      case Connector.P2:
      return this.p0;
      case Connector.P3:
      return this.p1;
    }
  }
}

config
  .setFontDir("./assets")
  .setFontFamilyMappings({
    "Doto-Medium": "Doto-Medium.ttf",
  })
  .preloadFonts();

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

  const rand = new Random(settings.seed);

  const lines: Point[][] = [];
  const tiles: Tile[] = [];

  grid.cells().forEach((cell) => {
    const tile = rand.pick([
      new RoundTile(cell.x, cell.y, cell.width).rotate(rand.pick([0, 90, 180, 270])),
      new CrossTile(cell.x, cell.y, cell.width).rotate(rand.pick([0, 90, 180, 270])),
    ]);
    tiles.push(tile);
  });

  let current = tiles.pop()!;
  // Take top, p0, this is the M of the first line
  lines.push(current.pathSection(Connector.P0));
  // Take the left, p3, this is the M of the second line
  lines.push(current.pathSection(Connector.P3));
  const LIMIT = 1000;
  let tries = 0;
  while (tiles.length > 0) {
    if (tries++ > LIMIT) {
      console.log("Too many tries");
      break;
    }

    // Find the point where it connects to.
    // Find the tile that has that point as p0, p1, p2, p3
    const connectsToIdx = tiles.findIndex((tile) => tile.p0 === current.connectsPointTo(Connector.P0));
    current = tiles.splice(connectsToIdx, 1)[0];
    lines.push(current.pathSection(Connector.P0))
  }

  console.log(lines);

  lines.forEach((line) => {
    const start = line.shift()!;
    canvas.circle(0.1).center(start.x, start.y).fill("red");
    const lineSegments = line.map((point) => `L ${point.x} ${point.y}`).join(" ");
    const dataString = `M ${start.x} ${start.y} ${lineSegments}`;
    console.log(dataString);
    canvas.path(dataString).fill("none").stroke({ color: "black", width: 0.1 });
    // canvas.path(`M ${start.x} ${start.y} L ${end.x} ${end.y}`).fill("none").stroke("black").strokeWidth(0.01).strokeLinecap("round").strokeLinejoin("round");`

  })

  // lines.forEach((line) => {
  //   canvas.path(line).fill("none").stroke("black");
  // });


//   grid.cells().forEach((cell) => {
//     const tile = rand.pick([
//       new RoundTile().rotate(rand.pick([0, 90, 180, 270])),
//       new CrossTile().rotate(rand.pick([0, 90, 180, 270])),
//     ]);
//
//     const g = canvas
//       .group()
//       .translate(cell.x, cell.y)
//       .scale(cell.width / 2)
//       .fill("none");
//
//     if (cell.row >= 0) {
//       lines.push([tile.p0, tile.p1, tile.p2, tile.p3])
//     }
//
//     g.circle(0.1).center(tile.p0.x, tile.p0.y).fill("red").stroke("none");
//     g.circle(0.1).center(tile.p1.x, tile.p1.y).fill("yellow").stroke("none");
//     g.circle(0.1).center(tile.p2.x, tile.p2.y).fill("green").stroke("none");
//     g.circle(0.1).center(tile.p3.x, tile.p3.y).fill("blue").stroke("none");
//
//     // g.path(tile.pathSections().join(" ")).stroke("#000");
//   });

  return drawing.svg();
}

Vormen(draw, defaultSettings);
