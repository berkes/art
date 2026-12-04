import {
  type DrawFunction,
  Drawing,
  Point,
  Random,
  RoundedPathBuilder,
  Settings,
  type SettingsData,
  StandardSize,
  Vormen,
} from "@berkes/vormen";

const defaultSettings = {
  seed: "1337",
  color_fg: "black",
  rounding: 6,
  nLoops: 12,
  nCorners: 24,
  snap: 6,
  xOffset: 4,
  yOffset: 4,
  line_width: 1,
};

const draw: DrawFunction = (rawSettings: SettingsData): string => {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const drawing = new Drawing()
    .withStandardSize(StandardSize.A4)
    .withMargin(40);

  const canvas = drawing.build();

  const rand = new Random(settings.seed);
  const startingPoint = new Point(
    rand.between(0, drawing.width),
    rand.between(0, drawing.height),
  );

  const points: Point[] = [startingPoint];

  let dir: "x" | "y" = "x";
  for (let i = 1; i < settings.nCorners; i++) {
    let newPoint;

    const lastPoint = points[i - 1]!;
    if (dir === "x") { // A horizontal line
      // A random number to move X between 0 and the width of the canvas
      const upper = (drawing.width - settings.nLoops * settings.xOffset) - lastPoint.x;
      const lower = -lastPoint.x;
      const move = Math.round(rand.between(lower, upper) / settings.snap) *
        settings.snap;
      newPoint = new Point(lastPoint.x + move, lastPoint.y);
      dir = "y";
    } else { // A vertical line
      // A random number to move Y between 0 and the height of the canvas
      const upper = (drawing.height - settings.nLoops * settings.yOffset) - lastPoint.y;
      const lower = -lastPoint.y;
      const move = Math.round(rand.between(lower, upper) / settings.snap) *
        settings.snap;
      newPoint = new Point(lastPoint.x, lastPoint.y + move);
      dir = "x";
    }

    points.push(newPoint);
  }
  // And finally add a point that shares an X with the last point and a Y with the first, so we close the loop in a perpendicular angle
  points.push(
    new Point(points[points.length - 1].x, startingPoint.y),
  );

  // Then we remove duplicate points
  const uniquePoints = points.reduce((acc: Point[], point) => {
    if (!acc.some(o => point.equals(o))) {
      acc.push(point);
    }
    return acc;
  }, []);
  const pathBuilder = new RoundedPathBuilder(uniquePoints)
    .withClosed(true)
    .withRounding(settings.rounding)
    .withRoundingConstrained(true);

  for (let i = 0; i < settings.nLoops; i++) {
    const rounding = settings.rounding * (i + 1);
    const data = pathBuilder.withRounding(rounding).build();
    canvas.path(data).fill("none").stroke({
      color: settings.color_fg,
      width: settings.line_width,
    }).translate(settings.xOffset * i, settings.yOffset * i);
  }

  return drawing.svg();
};

Vormen(draw, defaultSettings);
