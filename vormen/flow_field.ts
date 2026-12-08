import {
  Drawing,
  MetadataBuilder,
  Noise,
  Point,
  Random,
  Settings,
  type SettingsData,
  StandardSize,
  Vector,
  Vormen
} from "@berkes/vormen";
import { Path, type PathArrayAlias } from "@svgdotjs/svg.js";
import findPathIntersections from "path-intersection";

const defaultSettings = {
  seed: 123456789,
};

function draw(rawSettings: SettingsData): string {
  const settings =  Settings.parse(defaultSettings, rawSettings);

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
    .withSoftMargin(40)
    .withStandardSize(StandardSize.A5)
    .withMetadata(metadata);

  const canvas = drawing.build();

  const rand = new Random(settings.seed);
  const noise = new Noise(settings.seed);

  // const centerVec = new Vector(drawing.center.x, drawing.center.y);
  // const roos = canvas.group();
  // roos.translate(centerVec.x, centerVec.y);
  // for(let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
  //   const vec = new Vector(Math.cos(angle), Math.sin(angle));
  //   roos.add(SVG(vec.scale(60.0).debug()));
  //   roos.text(angle.toFixed(2)).cx(vec.scale(70.0).x).cy(vec.scale(70.0).y)
  //   roos.text((angle * 180 / Math.PI).toFixed(2)).cx(vec.scale(70.0).x).cy(vec.scale(70.0).y + 10).font({size: 8});
  // }
  // console.log(roos.svg());


  const edge = new Path().plot([
    ['M', 0, 0],
    ['L', drawing.width, 0],
    ['L', drawing.width, drawing.height],
    ['L', 0, drawing.height],
    ['z']
  ]).stroke({color: "black", width: 10 }).fill("red");

  const lines: Path[] = [];
  const edgeLength = edge.length();
  const angle =  Math.PI / 6.0; //(Math.PI * 3.0) / 4.0;

  // Draw a line through the topRight Point, perpendicular to angle
  const anchorLine = new Path().plot([
    ['M', Math.cos(angle + Math.PI / 2.0) * -edgeLength, Math.sin(angle + Math.PI / 2.0) * -edgeLength],
    ['L', Math.cos(angle + Math.PI / 2.0) * edgeLength, Math.sin(angle + Math.PI / 2.0) * edgeLength]
  ]).stroke({color: "black", width: 1 });

  const vec = new Vector(Math.cos(angle), Math.sin(angle));

  for (let dist = 0; dist < anchorLine.length(); dist += 10) {
    const thisPtEdge = anchorLine.pointAt(dist);
    const thisPt: Point = new Point(thisPtEdge.x, thisPtEdge.y);
    // Cast a line in the direction of angle
    // Find where that line intersects with the edge.
    const cast = new Path().plot([
      ['M', vec.scale(-edgeLength).x + thisPt.x, vec.scale(-edgeLength).y + thisPt.y],
      ['L', vec.scale(edgeLength).x + thisPt.x, vec.scale(edgeLength).y + thisPt.y]
    ]).stroke({color: "black", width: 1 });
    const intersections = findPathIntersections(edge.attr('d'), cast.attr('d'));
    if (intersections.length > 1) {
      const begin = intersections[0];
      const end = intersections[1];
      const line = new Path().plot([
        ['M', begin.x, begin.y],
        ['L', end.x, end.y]
      ]).stroke({color: "black", width: 1 });
      lines.push(line);
    }
  }

  // Distort the hatching
  const distortedLines: Path[] = [];
  lines.forEach((line) => {
    const pathArray: PathArrayAlias = [
      ["M", line.pointAt(0).x, line.pointAt(0).y]
    ];

    for (let dist = 10; dist < line.length(); dist += 10) {
      const pnative = line.pointAt(dist);
      const point = new Point(pnative.x, pnative.y);
      const v = (noise.get(point.x, point.y, 0.005) + 1) * 10;
      // move point V units.
      point.x += v;
      point.y += v;
      pathArray.push(["L", point.x, point.y]);
    }

    distortedLines.push(new Path().plot(pathArray).stroke({color: "black", width: 1 }).fill("none"));
  });

  // Cut out the moon
  const radius = 90;
  const randomPoint = rand.point({ x: radius, y: radius, width: drawing.width - radius, height: drawing.height - radius });
  const cx = randomPoint.x;
  const cy = randomPoint.y;
  const rx = radius;
  const ry = radius;
  const moon = new Path().plot([
  		[ "M", cx - rx, cy ],
  		[ "A", rx, ry, 0, 0, 0, cx + rx, cy ],
  		[ "A", rx, ry, 0, 0, 0, cx - rx, cy ],
  		["z"]
  ]);

	const cutLines: Path[] = [];

  // loop over the lines and find the ones that intersect with the moon
  // and create new lines that stop at the intersections
  distortedLines.forEach((line) => {
    const intersections = findPathIntersections(line.attr('d'), moon.attr('d')).sort((a, b) => a.segment1 - b.segment2);
    if (intersections.length > 1) {
      console.log(intersections)
      const start = line.pointAt(0);
      const end = line.pointAt(line.length());

      const cutOffA = new Path().plot([
        ['M', start.x, start.y],
        ['L', intersections[0].x, intersections[0].y]
      ]).stroke({color: "blue", width: 1 });
      cutLines.push(cutOffA);

      const cutOffB = new Path().plot([
        ['M', intersections[1].x, intersections[1].y],
        ['L', end.x, end.y]
      ]).stroke({color: "red", width: 1 });
      cutLines.push(cutOffB);
    } else {
      cutLines.push(line);
    }
  });

  cutLines.forEach((l) => canvas.add(l));

  return drawing.svg();
}

Vormen(draw, defaultSettings);
