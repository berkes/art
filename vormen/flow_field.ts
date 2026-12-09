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

	const cutLines: Path[] = [];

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
