import { Drawing, loadPalette, Point, Scheme, Settings, type SettingsData, StandardSize, Vormen } from "@berkes/vormen";
import { type ArrayXY, G } from "@svgdotjs/svg.js";


const defaultSettings = {
  "size": 100,
  "scheme": "Sengela"
};

// Deliberately not made a setting, because changing this
// requires improving the math in the unit-cube. And
// will cause weird looking results
const ANGLE = 30;

class UnitCube {
  private readonly _angle: number;
  private readonly _height: number;

  constructor(angle: number) {
    this._angle = angle;
    this._height = Math.sin(angle * Math.PI / 180);
  }

  topPoints(): ArrayXY[] {
    return [
      [0,0],
      [1, -this._height],
      [2, 0],
      [1, this._height],
      [0,0]
    ];
  }

  leftPoints(): ArrayXY[] {
    return [
      [0,0],
      [1, this._height],
      [1, this._height + 1],
      [0, 1],
      [0,0]
    ];
  }

  rightPoints(): ArrayXY[] {
    return [
      [2, 0],
      [2, 1],
      [1, this._height + 1],
      [1, this._height],
      [2, 0]
    ];
  }

  // Total height, projected
  get height(): number {
    return this._height + 1;
  }

  get width(): number {
    return 2;
  }
}

class Block {
  private readonly _origin: Point;
  private readonly _size: number;

  private readonly _cube = new UnitCube(ANGLE);

  constructor(origin: Point, size: number) {
    this._origin = origin;
    this._size = size;
  }

  svg(colorScheme: Scheme): G {
    const topP = this._cube.topPoints();
    const leftP = this._cube.leftPoints();
    const rightP = this._cube.rightPoints();

    const g = new G().scale(this._size).translate(this._origin.x, this._origin.y);

    g.polygon(topP).fill(colorScheme.get("roof")).stroke("none");
    g.polygon(leftP).fill(colorScheme.get("front-left")).stroke("none");
    g.polygon(rightP).fill(colorScheme.get("front-right")).stroke("none");

    return g;
  }

  get width(): number {
    return this._size * this._cube.width;
  }

  get height(): number {
    return this._size * this._cube.height;
  }
}

async function draw(rawSettings: SettingsData): Promise<string> {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const palette = await loadPalette(settings.scheme);
  const scheme = new Scheme(palette, { roof: "roof", "front-left": "front-left", "front-right": "front-right" });

  const drawing = new Drawing()
    .withStandardSize(StandardSize.A5)
    .withMargin(20);

  const canvas = drawing.build();

  const origin = new Point(0, 0);
  let block = new Block(origin, settings.size);

  const unevenOffset = -settings.size;

  for (let r = 0; r < 8; r++) {
    const offset = (r % 2 === 0 ? 0 : unevenOffset);
    for (let c = 0; c < 6; c++) {
      const xOff = (block.width * c) + offset + origin.x;
      const yOff = (block.height * r) + origin.y;

      block = new Block(new Point(xOff, yOff), settings.size);
      canvas.add(block.svg(scheme));
    }
  }

  return drawing.svg();
}

Vormen(draw, defaultSettings);
