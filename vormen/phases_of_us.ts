
import {
constrain,
  Drawing,
  loadPalette,
  MetadataBuilder,
  Noise,
  type PathArray,
  PathBuilder,
  type PathSegment,
  Point,
  Random,
  Scheme,
  Settings,
  type SettingsData,
  StandardSize,
  Vector,
  Vormen,
} from "@berkes/vormen";
import { HobbyPathBuilder } from "../../vormen-lib/src/path/hobby_path_builder.ts";

const defaultSettings = {
  seed: 776899, //538852 is one with both curls and narrow bands
  filename: "saves/flow_field-${settings.seed}.svg",
  lineWidth: 2,
  scheme: "FluffySweets",
};

async function draw(rawSettings: SettingsData): Promise<string> {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const palette = await loadPalette(settings.scheme);
  const scheme = new Scheme(palette, { bg: "Yellow", main: "Pink", support: "LilacPink", support2: "Purple" });

  const metadata = new MetadataBuilder()
    .title("The Phases of Us")
    .description("Two bodies merging and then separating")
    .author("Bèr Kessels")
    .copyright("Copyright 2026 Bèr Kessels")
    .date(new Date())
    .url("https://github.com/berkes/art/vormen/")
    .license("https://creativecommons.org/licenses/by/4.0/")
    .keywords(["metaballs", "isolines", "generative", "plotter"])
    .settings(settings.asRecord())
    .build();

  const drawing = new Drawing()
    .withMargin(60)
    .withStandardSize(StandardSize.A4)
    .withBackgroundColor(scheme.get("bg"))
    .withMetadata(metadata);

  const canvas = drawing.build();
  const rand = new Random(settings.seed);

  const railsA: Point[] = [];
  for (let i = 0; i < 10; i++) {
     railsA.push(rand.point({ x: drawing.width / 4, y: drawing.height / 4, width: drawing.width /4, height: drawing.height /4 }));
  }

  const railsB: Point[] = [];
  for (let i = 0; i < 10; i++) {
     railsB.push(rand.point({ x: drawing.width / 2, y: drawing.height / 2, width: drawing.width /4, height: drawing.height /4 }));
  }

  // The middle points in railsB instersect with RailsA
  railsB[3] = railsA[7];
  railsB[4] = railsA[6];
  railsB[5] = railsA[5];
  railsB[6] = railsA[4];
  railsB[7] = railsA[3];

  railsA.forEach((p) => {
    canvas.circle(10).cx(p.x).cy(p.y).fill(scheme.get("support"));
  });
  railsB.forEach((p) => {
    canvas.circle(10).cx(p.x).cy(p.y).fill(scheme.get("support2"));
  });

  const curveA = new HobbyPathBuilder(railsA);
  const pathA = canvas.path(curveA.build()).stroke({ color: scheme.get("main"), dasharray: "10,10" }).fill("none");
  const curveB = new HobbyPathBuilder(railsB);
  const pathB = canvas.path(curveB.build()).stroke({ color: scheme.get("support2"), dasharray: "10,10" }).fill("none");

  // Walk over both lines and draw circles at a distance
  for (let i = 0; i < 1; i+= 0.01) {
    const pA = Point.from(pathA.pointAt(pathA.length() * i));
    const pB = Point.from(pathB.pointAt(pathB.length() * i));

    const dist = pA.dist(pB);

    const radius = constrain((40 * 20) / dist, 20, 60);
    canvas.circle(radius).cx(pA.x).cy(pA.y).fill("none").stroke({ color: scheme.get("main")});
    canvas.circle(radius).cx(pB.x).cy(pB.y).fill("none").stroke({ color: scheme.get("main")});
  }


  return drawing.svg();
}

Vormen(draw, defaultSettings);
