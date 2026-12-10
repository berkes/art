import {
  Drawing,
  loadPalette,
  MetadataBuilder,
  Point,
  Random,
  RoundedPathBuilder,
  Scheme,
  Settings,
  type SettingsData,
  StandardSize,
  Vector,
  Vormen,
} from "@berkes/vormen";
import { Path } from "@svgdotjs/svg.js";
import { Delaunay } from "d3-delaunay";
import { Noise } from "../../vormen-lib/src/math/noise.ts";

type Pointy = { x: number; y: number };

const defaultSettings = {
  seed: "1234",
  cellCount: 30,
  nLoops: 30,
  innerSpace: 5,
  outerSpace: 5,
  roundingRadius: 40,
  strokeWidth: 1,
  palette: "FluffySweets",
  filename: "saves/cyclopean-masonry-${settings.seed}.svg",
};

async function draw(rawSettings: SettingsData): Promise<string> {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const scheme = new Scheme(
    await loadPalette(settings.palette),
    {
      bg: "Yellow",
      fg1: "Purple",
      fg2: "LilacPink",
      fg3: "Pink",
    },
  );

  const metadata = new MetadataBuilder()
    .title("Cyclopean masonry")
    .description("A grid of rounded rectangles with a noise-based offset")
    .author("Bèr Kessels")
    .copyright("Copyright 2026 Bèr Kessels")
    .date(new Date())
    .url("https://github.com/berkes/art/vormen/")
    .license("https://creativecommons.org/licenses/by/4.0/")
    .keywords(["generative", "plotter"])
    .settings(settings.asRecord()) // store the seed and other settings as JSON
    .build();

  const drawing = new Drawing()
    .withStandardSize(StandardSize.A4)
    .withMargin(80)
    .withMetadata(metadata)
    .withBackgroundColor(scheme.get("bg"));

  const canvas = drawing.build();

  const rand = new Random(settings.seed);
  const noise = new Noise(settings.seed);

  const corePoints: Point[] = [];

  // place core points on random places
  for (let i = 0; i < settings.cellCount; i++) {
    corePoints.push(rand.point({
      x: 0,
      y: 0,
      width: drawing.width,
      height: drawing.height,
    }));
  }

  const coords = points2xys(corePoints);
  const delauney = Delaunay.from(coords);
  const voronoi = delauney.voronoi([0, 0, drawing.width, drawing.height]);

  for (const cornerPoints of voronoi.cellPolygons()) {
    // From each cornerPoint, draw a line towards the circumcenter
    const core = corePoints[cornerPoints.index];

    const cornerLines: { path: Path; len: number }[] = [];
    for (const corner of cornerPoints.slice(0, -1)) {
      const path = new Path().plot([
        ["M", corner[0], corner[1]],
        ["L", core.x, core.y],
      ]).stroke({ color: scheme.get("fg3"), dasharray: "2,2" });
      const len = path.length() - (settings.innerSpace + settings.outerSpace);
      cornerLines.push({ path, len });
    }

    // Walk towards the core around the cornerlines
    for (let i = 0; i < settings.nLoops; i++) {
      let isoLine = new RoundedPathBuilder([]).withClosed(true).withRounding(
        settings.roundingRadius,
      ).withRoundingConstrained(true);

      cornerLines.forEach((line) => {
        const t = Math.pow(i / settings.nLoops, 4);
        const dist = Math.min(line.len, Math.max(line.len * t, settings.strokeWidth * 2));
        const point = line.path.pointAt(dist + settings.outerSpace);
        const noiseVal = noise.get(point.x, point.y, 0.005);
        const jiggle = Vector.unit().rotate(noiseVal * Math.PI).scale(7);
        const jiggledPt = constrainedPoint(new Point(point.x, point.y).add(jiggle), 0, 0, drawing.width, drawing.height);
        isoLine = isoLine.push(jiggledPt);
      });

      canvas.path(isoLine.build()).fill("none").stroke(scheme.get("fg3"));
    }
  }

  return drawing.svg();
}

Vormen(draw, defaultSettings);

///=== Utils
function points2xys(points: { x: number; y: number }[]): [number, number][] {
  return points.map((p) => [p.x, p.y]);
}

function constrainedPoint(wantedPoint: Point, x: number, y: number, width: number, height: number): Point {
  return new Point(
    Math.max(x, Math.min(wantedPoint.x, x + width)),
    Math.max(y, Math.min(wantedPoint.y, y + height)),
  );
}
