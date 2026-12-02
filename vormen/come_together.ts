import {
  Drawing,
  Margin,
  MetadataBuilder,
  Point,
  Random,
  Settings,
  type SettingsData,
  StandardSize,
  SvgFont,
  TextBuilder,
  Vormen
} from "@berkes/vormen";

class Vertex {
  public position: Point;

  constructor(
    private readonly id: string,
    public label: string[] = [],
  ) {
    this.position = new Point(0, 0);
  }

  toString(): string {
    return this.id
  }

  hasLabel(operation: string): boolean {
    return this.label.includes(operation);
  }

  excludesLabel(operation: string): boolean {
    return !this.hasLabel(operation);
  }

  addLabel(operation: string): Vertex {
    this.label.push(operation);
    return this;
  }

  removeLabel(operation: string): Vertex {
    this.label = this.label.filter((label) => label !== operation);
    return this;
  }

  toggleLabel(operation: string): Vertex {
    if (this.hasLabel(operation)) {
      this.removeLabel(operation);
    } else {
      this.addLabel(operation);
    }
    return this;
  }
}
type Cells = Map<number, Vertex>;
type Grid = Map<number, Cells>;
type OperationFn = (vertices: Vertex[]) => Vertex[];

class Edge {
  constructor(
    public readonly source: Vertex,
    public readonly target: Vertex,
    public label: string[] = [],
  ) {}

  toString(): string {
    return `${this.label} ${this.source}->${this.target}`
  }

  hasLabel(operation: string): boolean {
    return this.label.includes(operation);
  }

  excludesLabel(operation: string): boolean {
    return !this.hasLabel(operation);
  }

  addLabel(operation: string): Edge {
    this.label.push(operation);
    return this;
  }

  removeLabel(operation: string): Edge {
    this.label = this.label.filter((label) => label !== operation);
    return this;
  }

  toggleLabel(operation: string): Edge {
    if (this.label.includes(operation)) {
      this.removeLabel(operation);
    } else {
      this.addLabel(operation);
    }
    return this;
  }
}

const defaultSettings = {
  seed: "538830",
  layout: "around-me",
  circleRadius: 1,
  strokeWidth: 0.5,
  columns: 60,
  rows: 12,
  adjustAt: 2.0,
};

function draw(rawSettings: SettingsData): string {
  const settings = Settings.parse(defaultSettings, rawSettings);
  const rnd = new Random(settings.seed);

  const lines = [
    "Each life, a line, that meets, parts, begins, and",
    "sometimes ends. Each year another chance to let",
    "beauty emerge from the interaction between our lives,",
    "our lines. Every composition unique."
  ]
  const metadata = new MetadataBuilder()
    .title("Our Lives Meet Somewhere")
    .description(lines.join(" "))
    .author("Bèr Kessels")
    .copyright("Copyright 2026 Bèr Kessels")
    .date(new Date())
    .url("https://github.com/berkes/art/vormen/")
    .license("https://creativecommons.org/licenses/by/4.0/")
    .keywords(["seasons", "graph", "generative", "plotter"])
    .settings(settings.asRecord()) // store the seed and other settings as JSON
    .build();

  const margins = new Margin(24, 34, 24, 24);

  const drawing = new Drawing()
    .withStandardSize(StandardSize.Postcard)
    .withBackgroundColor("white")
    .withMargin(margins)
    .withMetadata(metadata);

  const canvas = drawing.build();

  const rows: Grid = new Map<number, Cells>();
  const edges: Edge[] = [];
  let edgeId: number = 0;

  function split(parents: Vertex[]): Vertex[] {
    const newVertices: Vertex[] = [];
    for (const vertex of parents) {
      vertex.addLabel("split");
      const amount = rnd.between(1, 3);
      const labelIdx = rnd.between(0, amount - 1);
      for (let i = 0; i < amount; i++) {
        const label = (i == labelIdx && vertex.hasLabel("me")) ? ["me"] : [""];
        const newVertex = new Vertex(`s_${edgeId++}`, label);

        edges.push(new Edge(vertex, newVertex, label));

        newVertices.push(newVertex);
      }
    }

    return newVertices;
  }

  function merge(parents: Vertex[]): Vertex[] {
    const newVertex = new Vertex(`m_${edgeId++}`, ["merge"]);
    if (parents.some(v => v.hasLabel("me"))) {
      newVertex.addLabel("me");
    }

    parents.forEach(v => {
      const labels = v.hasLabel("me") ? ["me", "merge"] : ["merge"];
      edges.push(new Edge(v, newVertex, labels));
    });

    return [newVertex];
  }

  function hop(parents: Vertex[]): Vertex[] {
    const newVertices: Vertex[] = [];
    parents.forEach(v => {
      const labels = v.hasLabel("me") ? ["me", "hop"] : ["hop"];
      const newVertex = new Vertex(`h_${edgeId++}`, labels);

      newVertices.push(newVertex);
      edges.push(new Edge(v, newVertex, labels));
    });

    return newVertices;
  }

  function stop(parents: Vertex[]): Vertex[] {
    const stopIdx = rnd.between(0, parents.length - 1);
    const stopped = parents.splice(stopIdx, 1)[0];
    stopped.addLabel("stop");

    return hop(parents);
  }

  function start(parents: Vertex[]): Vertex[] {
    const newVertices = merge(parents);

    const newVertex = new Vertex(`b_${edgeId++}`, ["start"]);
    newVertices.push(newVertex);
    return newVertices;
  }

  function process(parents: Vertex[]): Vertex[] {
    const result: Vertex[] = [];

    const parentCount = parents.length;

    while (parents.length > 0) {
      const amount = rnd.between(1, 3);
      const toProcess = parents.splice(0, amount);

      let operationDistribution;
      if (toProcess.some(v => v.hasLabel("me"))) {
        operationDistribution = new Map<OperationFn, number>(
          [
            [hop, 0.1],
            [merge, 0.45],
            [split, 0.45]
          ]
        );
      } else if (parentCount > settings.columns * settings.adjustAt) {
        operationDistribution = new Map<OperationFn, number>(
          [
            [stop, 0.1],
            [hop, 0.1],
            [merge, 0.6],
            [split, 0.2]
          ]
        );
      } else if (parentCount < settings.columns / settings.adjustAt) {
        operationDistribution = new Map<OperationFn, number>(
          [
            [start, 0.1],
            [hop, 0.1],
            [merge, 0.2],
            [split, 0.6]
          ]
        );
      } else {
        operationDistribution = new Map<OperationFn, number>(
          [
            [stop, 0.02],
            [start, 0.04],
            [hop, 0.14],
            [merge, 0.4],
            [split, 0.4]
          ]
        );
      }

      const operation = rnd.weighted(operationDistribution);
      result.push(...operation(toProcess));
    }

    return result;
  }

  const roots = new Map<number, Vertex>();
  const meStart = Math.floor(settings.columns / 2) - 1;
  for (let i = 0; i < settings.columns; i++) {
    const labels = i === meStart ? ["me", "start"] : ["start"];
    roots.set(i, new Vertex(`r_${i}`, labels));
  }
  rows.set(0, roots);
  let previousRow = [...roots.values()];

  for (let i = 1; i < settings.rows; i++) {
    previousRow = process(previousRow);
    rows.set(i, new Map<number, Vertex>(previousRow.map((v, i) => [i, v])));
  }

  const firstRow = rows.get(0)!;
  const lastRow = rows.get(settings.rows - 1)!;
  // There is one "me" vertex per row; collect those in the middle rows,
  // because the pass-through needs outgoing edges for the second leg
  const meVertices: Vertex[] = [];
  rows.forEach((row, rowIndex) => {
    if (rowIndex === 0 || rowIndex === settings.rows - 1) return;
    const me = [...row.values()].find((v) => v.hasLabel("me"));
    if (me) meVertices.push(me);
  });

  function findRoute(from: Vertex, to: Vertex): Edge[]{
    if (from === to) return [];

    // Build adjacency following edge direction (source -> target), so the
    // route can never go back up the rows
    const adjacency = new Map<Vertex, { vertex: Vertex; edge: Edge }[]>();
    for (const edge of edges) {
      if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
      adjacency.get(edge.source)!.push({ vertex: edge.target, edge });
    }

    // BFS from `from` to `to`, remembering the edge used to reach each vertex
    const visited = new Set<Vertex>([from]);
    const cameFrom = new Map<Vertex, { prev: Vertex; edge: Edge }>();
    const queue: Vertex[] = [from];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === to) break;

      for (const { vertex: neighbor, edge } of adjacency.get(current) ?? []) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        cameFrom.set(neighbor, { prev: current, edge });
        queue.push(neighbor);
      }
    }

    if (!cameFrom.has(to)) return [];

    // Walk backwards from `to` to `from` collecting edges
    const route: Edge[] = [];
    let cursor = to;
    while (cursor !== from) {
      const { prev, edge } = cameFrom.get(cursor)!;
      route.unshift(edge);
      cursor = prev;
    }

    return route;
  }

  // Find a "you" path: from the top row, through a "me" vertex, to the
  // bottom row, following edge direction, that is not the "me" path itself.
  // Not every "me" vertex has both legs, so try them in random order.
//   const nonMeStarts = [...firstRow.values()].filter((v) => v.excludesLabel("me"));
//   const nonMeEnds = [...lastRow.values()].filter((v) => v.excludesLabel("me"));
//
//   const shuffledMe = rnd.shuffle(meVertices);
//
//   const youRoute: Edge[] = shuffledMe
//     .map((candidate) => {
//       const legToMe = nonMeStarts
//         .map((start) => ({ start, route: findRoute(start, candidate) }))
//         .find((x) => x.route.length > 0);
//       const legFromMe = legToMe
//         ? nonMeEnds
//             .map((end) => ({ end, route: findRoute(candidate, end) }))
//             .find((x) => x.route.length > 0)
//         : undefined;
//       return legToMe && legFromMe
//         ? [...new Set([...legToMe.route, ...legFromMe.route])]
//         : [];
//     })
//     .find((route) => route.length > 0 && route.some((e) => e.excludesLabel("me"))) ?? [];
//
//   if (youRoute.length === 0) {
//     throw new Error(
//       'No path from the top row to the bottom row through a "me" vertex exists for this seed',
//     );
//   }
//
  // Mark all vertices in the first row as start
  firstRow.forEach((vertex) => vertex.addLabel("start"));

  // Mark all vertices in the last row as stop
  lastRow.forEach((vertex) => vertex.addLabel("stop"));

  const rowHeight = drawing.height / (settings.rows);
  const repositionAroundMe = (columnWidth: number = (drawing.width / settings.columns)) => {
    // Reposition all vertices
    const centerX = drawing.width / 2;
    rows.forEach((row, rowIndex) => {
      const meVertexIndex = findKeyForValue(row, (vertex) => vertex.hasLabel("me")) || -1;
      row.forEach((vertex, columnIndex) => {
        // meVertex gets an x of centerX,
        // all vertices before meVertex get an x of centerX - (meVertexIndex - columnIndex) * columnWidth
        // all vertices after meVertex get an x of centerX + (columnIndex - meVertexIndex) * columnWidth
        //let x = columnIndex * columnWidth;
        let x = centerX;
        if (meVertexIndex > columnIndex) {
          x = centerX - (meVertexIndex - columnIndex) * columnWidth;
        } else if (meVertexIndex < columnIndex) {
          x = centerX + (columnIndex - meVertexIndex) * columnWidth;
        }
        vertex.position = new Point(x, rowIndex * rowHeight);
      });
    });
  }

  // Width is dynamic to fit all vertices
  const repositionFitting = () => {
    rows.forEach((row, rowIndex) => {
      const columnWidth = drawing.width / (row.size - 1);
      row.forEach((vertex, columnIndex) => {
        vertex.position = new Point(columnIndex * columnWidth, rowIndex * rowHeight);
      });
    });
  }

  // Width is fixed by taking the widest row
   const repositionWidest = () => {
     const columnWidth = drawing.width / (Math.max(...rows.values().map(row => row.size)) - 1);
     rows.forEach((row, rowIndex) => {
       row.forEach((vertex, columnIndex) => {
         vertex.position = new Point(columnIndex * columnWidth, rowIndex * rowHeight);
       });
     });
   }

   // Width is fixed by taking the widest row Centered around me
    const repositionWidestAroundMe = () => {
      const columnWidth = drawing.width / (Math.max(...rows.values().map(row => row.size)) - 1);
      repositionAroundMe(columnWidth);
    }

  // Width is fixed based on settings.columns
  const repositionGrid = () => {
    const columnWidth = drawing.width / settings.columns;

    rows.forEach((row, rowIndex) => {
      row.forEach((vertex, columnIndex) => {
        vertex.position = new Point(columnIndex * columnWidth, rowIndex * rowHeight);
      });
    });
  }


  switch(settings.layout) {
    case "around-me":
      repositionAroundMe();
      break;
    case "widest":
      repositionWidest();
      break;
    case "widest-around-me":
      repositionWidestAroundMe();
      break;
    case "fitting":
      repositionFitting();
      break;
    case "grid":
      repositionGrid();
      break;
    default:
      throw new Error(`Unknown layout: ${settings.layout}`);
  }


  // Mark the found route as "you" (overwrites the previous label for now)
  // const youVertices = new Set<Vertex>(youRoute.flatMap((e) => [e.source, e.target]));
  // youRoute.forEach((edge) => { edge.addLabel("you"); });
  // youVertices.forEach((vertex) => { vertex.addLabel("you"); });

  const linesGroup = canvas.group().id("lines")
  const meGroup = canvas.group().id("me")
    .attr("groupmode", "layer", "http://www.inkscape.org/namespaces/inkscape")
    .attr("label", "Me Layer", "http://www.inkscape.org/namespaces/inkscape");
  const youGroup = canvas.group().id("you")
    .attr("groupmode", "layer", "http://www.inkscape.org/namespaces/inkscape")
    .attr("label", "You Layer", "http://www.inkscape.org/namespaces/inkscape");

  const ctrlPointOffset = rowHeight / 1.6;

  edges.forEach((edge) => {
    const width = settings.strokeWidth;
    const sourceVertex = edge.source;
    const targetVertex = edge.target;
    const sourcePos = edge.source.position;
    const targetPos = edge.target.position;

    const pathData = `M ${sourcePos.x},${sourcePos.y}
                  C ${sourcePos.x} ${sourcePos.y + ctrlPointOffset}
                    ${targetPos.x} ${targetPos.y - ctrlPointOffset}
                    ${targetPos.x} ${targetPos.y}`;
    if (edge.hasLabel("me"))  {
      meGroup.path(pathData).fill('none').stroke({ width: width, color: "red"});
    } else if (edge.hasLabel("you")) {
      youGroup.path(pathData).fill('none').stroke({ width: width, color: "orange"});
    } else {
      linesGroup.path(pathData).fill('none').stroke({ width: width, color: "black"});
    }

    if (sourceVertex.hasLabel("me")) {
      meGroup.circle(settings.circleRadius * 2).cx(sourcePos.x).cy(sourcePos.y).fill("white").stroke({width: width, color: "red"});
    }

    if (sourceVertex.hasLabel("you")) {
      youGroup.circle(settings.circleRadius * 1.5).cx(sourcePos.x).cy(sourcePos.y).fill("white").stroke({ width: width, color: "orange"});
    }

    if (sourceVertex.hasLabel("split") || sourceVertex.hasLabel("merge")) {
      linesGroup.circle(settings.circleRadius).cx(sourcePos.x).cy(sourcePos.y).fill("white").stroke({ width: width, color: "green"});
    }

    if (sourceVertex.hasLabel("start")) {
      linesGroup.circle(settings.circleRadius).cx(sourcePos.x).cy(sourcePos.y).fill("white").stroke({ width: width, color: "blue"});
    }

    if (targetVertex.hasLabel("stop")) {
      linesGroup.circle(settings.circleRadius).cx(targetPos.x).cy(targetPos.y).fill("white").stroke({ width: width, color: "cyan"});
    }
  });
  linesGroup.transform({ translateY: (settings.strokeWidth * 4 * 2)  });
  linesGroup.scale(1.0, (drawing.height / (drawing.height +  settings.circleRadius)))
  meGroup.transform({ translateY: (settings.strokeWidth * 4 * 2)  });
  meGroup.scale(1.0, (drawing.height / (drawing.height +  settings.circleRadius)))
  youGroup.transform({ translateY: (settings.strokeWidth * 4 * 2)  });
  youGroup.scale(1.0, (drawing.height / (drawing.height +  settings.circleRadius)))

  //==== Backside of the postcard: a description
  const descriptionLayer = canvas.group().id("backside");
  const text = new TextBuilder()
    .content(`${metadata.title} N° ${settings.seed}`)
    .font(SvgFont.named("EMSReadability"))
    .size(6) // cap height in user units
    .x(0) // left edge of the text
    .y(10) // baseline of the text
    .color("#000")
    .strokeWidth(1)
    .letterSpacing(0)
    .build();
  text.addTo(descriptionLayer);

  let prevLine = text;
  lines.forEach((line, i) => {
    // Move all the lines an emptyline down
    const yOff = i === 0 ? prevLine.height : 0;

    const thisLine = new TextBuilder()
      .content(`${line}`)
      .font(SvgFont.named("EMSReadability"))
      .size(6)
      .x(0)
      .y(prevLine.height + prevLine.y + yOff)
      .color("#000")
      .strokeWidth(1)
      .letterSpacing(0)
      .build();

     thisLine.addTo(descriptionLayer);

    prevLine = thisLine;
  });

  descriptionLayer.transform({ translateX: drawing.width - 4, translateY: 4, rotate: 90, origin: "top left"});
  descriptionLayer.hide();

  return drawing.svg();
}

Vormen(draw, defaultSettings);


//===== utils
type SearchFn<V> = (value: V) => boolean;
function findKeyForValue<K, V>(map: Map<K, V>, callback: SearchFn<V>): K | undefined {
  for (const [key, value] of map.entries()) {
      if (callback(value)) {
        return key;
      }
  }
  return undefined;
}
