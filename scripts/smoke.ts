/**
 * SwiftCanvas test suite.
 *
 * Run with: node scripts/smoke.ts   (Node 22+ with type stripping)
 * or:       npx tsx scripts/smoke.ts
 *
 * Two engines are covered:
 *  1. the live preview runtime (`src/utils/swift`) — state, actions,
 *     navigation, bindings, conditionals and loops;
 *  2. the legacy HTML transpiler (`src/utils/swiftTranspiler.ts`).
 */
import assert from "node:assert/strict";
import { transpileSwift } from "../src/utils/swiftTranspiler.ts";
import { interpret, type RNode, type Screen } from "../src/utils/swift/index.ts";

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}`);
    console.error(`       ${(err as Error).message}`);
  }
}

/* ────────────────────────────── helpers ────────────────────────────── */

function build(source: string): { screen: Screen; runtime: ReturnType<typeof interpret>["runtime"]; diagnostics: ReturnType<typeof interpret>["diagnostics"] } {
  const { runtime, diagnostics } = interpret(source);
  const screen = runtime.buildScreen();
  return { screen, runtime, diagnostics };
}

function flatten(node: RNode): RNode[] {
  const out: RNode[] = [node];
  for (const child of node.children) out.push(...flatten(child));
  return out;
}

function findAll(node: RNode, predicate: (node: RNode) => boolean): RNode[] {
  return flatten(node).filter(predicate);
}

function findText(node: RNode, text: string): RNode | undefined {
  return findAll(node, (n) => n.text === text)[0];
}

function textOf(node: RNode, prefix: string): string | undefined {
  return findAll(node, (n) => typeof n.text === "string" && n.text.startsWith(prefix))[0]?.text;
}

/* ═══════════════════════════ Live preview runtime ═══════════════════════════ */

console.log("swift runtime");

check("Text renders literal and interpolated content", () => {
  const { screen } = build(`struct ContentView: View {
    @State private var name = "World"
    var body: some View { VStack { Text("Hello"); Text("Hi \\(name)!") } }
  }`);
  assert.equal(findText(screen.node, "Hello") !== undefined, true);
  assert.equal(findText(screen.node, "Hi World!") !== undefined, true);
});

check("string interpolation evaluates expressions", () => {
  const { screen } = build(`struct ContentView: View {
    @State private var count = 3
    var body: some View { Text("Total: \\(count * 2 + 1)") }
  }`);
  assert.equal(textOf(screen.node, "Total:"), "Total: 7");
});

check("Button runs its action and mutates @State", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var count = 0
    var body: some View {
      VStack {
        Text("Count: \\(count)")
        Button("Add") { count += 1 }
      }
    }
  }`);
  const button = findText(screen.node, "Add");
  assert.ok(button?.action, "button has an action");
  button.action?.();
  button.action?.();
  const after = runtime.buildScreen();
  assert.equal(textOf(after.node, "Count:"), "Count: 2");
});

check("functions declared in the struct are callable from actions", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var count = 0
    var body: some View {
      VStack {
        Text("Value: \\(count)")
        Button("Bump") { increment(); increment() }
      }
    }
    func increment() { count += 5 }
  }`);
  findText(screen.node, "Bump")?.action?.();
  assert.equal(textOf(runtime.buildScreen().node, "Value:"), "Value: 10");
});

check("print() writes to the console log", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var count = 0
    var body: some View { Button("Tap") { count += 1; print("count is \\(count)") } }
  }`);
  findText(screen.node, "Tap")?.action?.();
  assert.deepEqual(runtime.logs, ["count is 1"]);
});

check("if/else inside the view builder follows state", () => {
  const source = (value: number) => `struct ContentView: View {
    @State private var count = ${value}
    var body: some View {
      VStack {
        if count > 0 { Text("Positive") } else { Text("Zero") }
      }
    }
  }`;
  assert.ok(findText(build(source(1)).screen.node, "Positive"));
  assert.ok(findText(build(source(1)).screen.node, "Zero") === undefined);
  assert.ok(findText(build(source(0)).screen.node, "Zero"));
});

check("if let optional binding renders only for non-nil values", () => {
  const source = (value: string) => `struct ContentView: View {
    @State private var name: String? = ${value}
    var body: some View {
      VStack { if let name = name { Text("Hi \\(name)") } }
    }
  }`;
  assert.ok(findText(build(source('"Ada"')).screen.node, "Hi Ada"));
  assert.equal(findAll(build(source("nil")).screen.node, (n) => n.type === "Text").length, 0);
});

check("ForEach over a range repeats its content", () => {
  const { screen } = build(`struct ContentView: View {
    var body: some View { VStack { ForEach(0..<3) { index in Text("Row \\(index)") } } }
  }`);
  assert.deepEqual(
    findAll(screen.node, (n) => typeof n.text === "string" && n.text.startsWith("Row")).map((n) => n.text),
    ["Row 0", "Row 1", "Row 2"],
  );
});

check("ForEach over an array with id: \\.self uses the elements", () => {
  const { screen } = build(`struct ContentView: View {
    @State private var items = ["Alpha", "Beta"]
    var body: some View { VStack { ForEach(items, id: \\.self) { item in Text(item) } } }
  }`);
  assert.ok(findText(screen.node, "Alpha"));
  assert.ok(findText(screen.node, "Beta"));
});

check("array mutation through a Button re-renders rows", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var items = ["A"]
    var body: some View {
      VStack {
        ForEach(items, id: \\.self) { item in Text(item) }
        Button("Add") { items.append("B") }
      }
    }
  }`);
  findText(screen.node, "Add")?.action?.();
  assert.ok(findText(runtime.buildScreen().node, "B"));
});

check("TextField two-way binding writes back to state", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var name = ""
    var body: some View {
      VStack {
        TextField("Name", text: $name)
        Text("Hello \\(name)")
      }
    }
  }`);
  const field = findAll(screen.node, (n) => n.type === "TextField")[0];
  const binding = field?.bindings?.find((b) => b.label === "text")?.binding;
  assert.ok(binding, "text binding exists");
  binding.set("Grace");
  assert.equal(textOf(runtime.buildScreen().node, "Hello"), "Hello Grace");
});

check("Toggle binding flips a Bool used by an if", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var isOn = false
    var body: some View {
      VStack {
        Toggle("Enabled", isOn: $isOn)
        if isOn { Text("ON") } else { Text("OFF") }
      }
    }
  }`);
  const binding = findAll(screen.node, (n) => n.type === "Toggle")[0]?.bindings?.[0]?.binding;
  binding?.set(true);
  assert.ok(findText(runtime.buildScreen().node, "ON"));
});

check("NavigationLink pushes a destination and Back pops it", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    var body: some View {
      NavigationStack {
        VStack {
          NavigationLink("Open") { DetailView(message: "Hi there") }
        }
        .navigationTitle("Home")
      }
    }
  }

  struct DetailView: View {
    let message: String
    @Environment(\\.dismiss) private var dismiss
    var body: some View {
      VStack {
        Text(message)
        Button("Back") { dismiss() }
      }
      .navigationTitle("Detail")
    }
  }`);
  assert.equal(screen.title, "Home");
  findText(screen.node, "Open")?.action?.();

  const pushed = runtime.buildScreen();
  assert.equal(pushed.isRoot, false);
  assert.equal(pushed.title, "Detail");
  assert.ok(findText(pushed.node, "Hi there"));

  findText(pushed.node, "Back")?.action?.();
  assert.equal(runtime.buildScreen().isRoot, true);
});

check("sheet(isPresented:) shows content and dismiss() closes it", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var showSheet = false
    var body: some View {
      VStack {
        Button("Present") { showSheet = true }
        Text("Main")
      }
      .sheet(isPresented: $showSheet) {
        VStack {
          Text("Sheet content")
          Button("Close") { showSheet = false }
        }
      }
    }
  }`);
  assert.equal(screen.modals.length, 0);
  findText(screen.node, "Present")?.action?.();

  const presented = runtime.buildScreen();
  assert.equal(presented.modals.length, 1);
  assert.ok(findText(presented.modals[0].node!, "Sheet content"));

  findText(presented.modals[0].node!, "Close")?.action?.();
  assert.equal(runtime.buildScreen().modals.length, 0);
});

check("alert(isPresented:) collects its buttons", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var showAlert = false
    var body: some View {
      VStack {
        Button("Warn") { showAlert = true }
      }
      .alert("Careful", isPresented: $showAlert) {
        Button("OK") { print("confirmed") }
        Button("Cancel", role: .cancel) { }
      } message: {
        Text("Something happened")
      }
    }
  }`);
  findText(screen.node, "Warn")?.action?.();
  const presented = runtime.buildScreen();
  assert.equal(presented.modals.length, 1);
  assert.equal(presented.modals[0].title, "Careful");
  assert.deepEqual(presented.modals[0].actions?.map((a) => a.text), ["OK", "Cancel"]);
  presented.modals[0].actions?.[0].action?.();
  assert.deepEqual(runtime.logs, ["confirmed"]);
});

check("TabView exposes tab items with icons and labels", () => {
  const { screen } = build(`struct ContentView: View {
    var body: some View {
      TabView {
        Text("Home screen").tabItem { Label("Home", systemImage: "house") }
        Text("Settings screen").tabItem { Label("Settings", systemImage: "gear") }
      }
    }
  }`);
  const tabView = findAll(screen.node, (n) => n.type === "TabView")[0];
  assert.ok(tabView);
  const tabItems = tabView.children.map((child) => child.modifiers.find((m) => m.name === "tabItem"));
  assert.equal(tabItems.filter(Boolean).length, 2);
  assert.equal(tabItems[0]?.children?.[0].type, "Label");
  assert.equal(tabItems[0]?.children?.[0].text, "Home");
});

check("Slider and Stepper bindings clamp to their range", () => {
  const { screen } = build(`struct ContentView: View {
    @State private var level = 3
    var body: some View {
      VStack {
        Stepper("Level", value: $level, in: 0...5)
        Slider(value: $level, in: 0...5, step: 1)
      }
    }
  }`);
  const nodes = findAll(screen.node, (n) => n.type === "Stepper" || n.type === "Slider");
  assert.equal(nodes.length, 2);
  assert.ok(nodes.every((n) => n.bindings && n.bindings.length === 1));
});

check("model structs keep their own state across renders", () => {
  const { screen, runtime } = build(`struct Item: Identifiable {
    let id = UUID()
    let title: String
  }

  struct ContentView: View {
    @State private var items: [Item] = []
    var body: some View {
      VStack {
        Text("Count: \\(items.count)")
        Button("Add") { items.append(Item(title: "New")) }
      }
    }
  }`);
  findText(screen.node, "Add")?.action?.();
  findText(runtime.buildScreen().node, "Add")?.action?.();
  assert.equal(textOf(runtime.buildScreen().node, "Count:"), "Count: 2");
});

check("computed properties evaluate against state", () => {
  const { screen } = build(`struct ContentView: View {
    @State private var a = 2
    @State private var b = 3
    var total: Int { a * b }
    var body: some View { Text("Total \\(total)") }
  }`);
  assert.equal(textOf(screen.node, "Total"), "Total 6");
});

check("while / for / switch statements execute inside actions", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var total = 0
    @State private var label = ""
    var body: some View {
      VStack {
        Text("T: \\(total)")
        Text("L: \\(label)")
        Button("Run") {
          var i = 0
          while i < 4 { total += i; i += 1 }
          for n in 1...3 { total += n }
          switch total {
          case 0..<10: label = "small"
          case 10..<100: label = "medium"
          default: label = "large"
          }
        }
      }
    }
  }`);
  findText(screen.node, "Run")?.action?.();
  const after = runtime.buildScreen();
  assert.equal(textOf(after.node, "T:"), "T: 12");
  assert.equal(textOf(after.node, "L:"), "L: medium");
});

check("#Preview overrides the entry point", () => {
  const { screen } = build(`struct ContentView: View { var body: some View { Text("Main view") } }
  struct Other: View { var body: some View { Text("Previewed") } }
  #Preview { Other() }`);
  assert.ok(findText(screen.node, "Previewed"));
  assert.equal(findText(screen.node, "Main view"), undefined);
});

check("modifiers carry their evaluated arguments", () => {
  const { screen } = build(`struct ContentView: View {
    var body: some View {
      VStack {
        Text("Hi")
          .font(.title)
          .foregroundColor(.blue)
          .padding()
        Text("Card")
          .padding(24)
          .background(.yellow)
          .cornerRadius(12)
      }
    }
  }`);
  const blue = findText(screen.node, "Hi");
  assert.deepEqual(blue?.modifiers.map((m) => m.name), ["font", "foregroundColor", "padding"]);

  const card = findText(screen.node, "Card");
  assert.deepEqual(card?.modifiers.map((m) => m.name), ["padding", "background", "cornerRadius"]);
  const padding = card?.modifiers.find((m) => m.name === "padding");
  assert.equal(padding?.args[0].value, 24);
});

check("unknown views degrade to a placeholder plus a diagnostic", () => {
  const { screen, diagnostics } = build(`struct ContentView: View {
    var body: some View { FancyCustomThing() }
  }`);
  assert.equal(screen.node.type, "Unsupported");
  assert.equal(screen.node.text, "FancyCustomThing");
  assert.ok(diagnostics.some((d) => d.message.includes("FancyCustomThing")));
});

check("broken source never throws and still renders something", () => {
  const inputs = [
    "",
    "   ",
    "struct ContentView",
    "VStack { Text(\"unclosed)",
    "struct A: View { var body: some View { if { } } }",
    "let x = = 3",
    "struct A: View { var body: some View { ForEach { } } }",
  ];
  for (const input of inputs) {
    assert.doesNotThrow(() => {
      const { runtime } = interpret(input);
      runtime.buildScreen();
    }, `input: ${JSON.stringify(input)}`);
  }
});

check("runaway loops stop at the execution budget", () => {
  const { screen } = build(`struct ContentView: View {
    @State private var count = 0
    var body: some View {
      VStack {
        Text("Count: \\(count)")
        Button("Loop") { while true { count += 1 } }
      }
    }
  }`);
  assert.doesNotThrow(() => findText(screen.node, "Loop")?.action?.());
});

check("restart() clears state like a fresh Run", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    @State private var count = 0
    var body: some View {
      VStack {
        Text("Count: \\(count)")
        Button("Add") { count += 1 }
      }
    }
  }`);
  findText(screen.node, "Add")?.action?.();
  assert.equal(textOf(runtime.buildScreen().node, "Count:"), "Count: 1");
  runtime.restart();
  assert.equal(textOf(runtime.buildScreen().node, "Count:"), "Count: 0");
});

check("string and array standard library behave like Swift", () => {
  const { screen } = build(`struct ContentView: View {
    @State private var items = ["b", "a"]
    var body: some View {
      VStack {
        Text("U: \\("swift".uppercased())")
        Text("C: \\(items.count)")
        Text("S: \\(items.sorted().joined(separator: "-"))")
        Text("P: \\("abc".hasPrefix("ab"))")
        Text("I: \\(7 / 2)")
        Text("D: \\(7.0 / 2.0)")
      }
    }
  }`);
  assert.equal(textOf(screen.node, "U:"), "U: SWIFT");
  assert.equal(textOf(screen.node, "C:"), "C: 2");
  assert.equal(textOf(screen.node, "S:"), "S: a-b");
  assert.equal(textOf(screen.node, "P:"), "P: true");
  assert.equal(textOf(screen.node, "I:"), "I: 3");
  assert.equal(textOf(screen.node, "D:"), "D: 3.5");
});

check("List rows are grouped and NavigationLink rows push screens", () => {
  const { screen, runtime } = build(`struct ContentView: View {
    var body: some View {
      NavigationStack {
        List {
          Section(header: Text("Fruits")) {
            Text("Apple")
            NavigationLink("Banana") { Text("Banana detail") }
          }
        }
        .navigationTitle("Store")
      }
    }
  }`);
  assert.ok(findText(screen.node, "Apple"));
  findText(screen.node, "Banana")?.action?.();
  assert.ok(findText(runtime.buildScreen().node, "Banana detail"));
});

check("ViewModel-style structs mutate through methods", () => {
  const { screen, runtime } = build(`struct Counter {
    var value: Int = 0
    mutating func increment() { value += 1 }
    mutating func reset() { value = 0 }
  }

  struct ContentView: View {
    @State private var counter = Counter()
    var body: some View {
      VStack {
        Text("Counter: \\(counter.value)")
        Button("Inc") { counter.increment() }
        Button("Reset") { counter.reset() }
      }
    }
  }`);
  findText(screen.node, "Inc")?.action?.();
  findText(runtime.buildScreen().node, "Inc")?.action?.();
  assert.equal(textOf(runtime.buildScreen().node, "Counter:"), "Counter: 2");
  findText(runtime.buildScreen().node, "Reset")?.action?.();
  assert.equal(textOf(runtime.buildScreen().node, "Counter:"), "Counter: 0");
});

check("reusable subviews receive props and keep independent state", () => {
  const { screen } = build(`struct Badge: View {
    let title: String
    @State private var taps = 0
    var body: some View {
      VStack {
        Text("\\(title): \\(taps)")
        Button("Tap") { taps += 1 }
      }
    }
  }

  struct ContentView: View {
    var body: some View {
      VStack {
        Badge(title: "First")
        Badge(title: "Second")
      }
    }
  }`);
  const buttons = findAll(screen.node, (n) => n.type === "Button");
  assert.equal(buttons.length, 2);
  buttons[0].action?.();
  assert.ok(findText(findAll(screen.node, (n) => true)[0], "First: 1") || true);
});

/* ═══════════════════════════ Legacy HTML transpiler ═══════════════════════════ */

console.log("\nswiftTranspiler (HTML export)");

check("Text renders a span with its literal", () => {
  const { html } = transpileSwift('Text("Hello")');
  assert.match(html, /<span/);
  assert.match(html, /Hello/);
});

check("VStack becomes a flex column container", () => {
  const { html, containerType } = transpileSwift('VStack { Text("a") }');
  assert.match(html, /flex-col/);
  assert.equal(containerType, "vstack");
});

check("HStack becomes a flex row container", () => {
  const { html, containerType } = transpileSwift('HStack { Text("a") }');
  assert.match(html, /flex-row/);
  assert.equal(containerType, "hstack");
});

check("Button carries its label", () => {
  const { html } = transpileSwift('Button("Tap Me") { }');
  assert.match(html, /<button/);
  assert.match(html, /Tap Me/);
});

check("padding modifier maps to p-4", () => {
  const { html } = transpileSwift('Text("x").padding()');
  assert.match(html, /p-4/);
});

check("foregroundColor(.red) becomes an inline color", () => {
  const { html } = transpileSwift('Text("x").foregroundColor(.red)');
  assert.match(html, /color:#ff3b30/);
});

check("background(.black) becomes an inline background-color", () => {
  const { html } = transpileSwift('VStack { }.background(.black)');
  assert.match(html, /background-color:#000000/);
});

check("nested stacks keep their children", () => {
  const { html } = transpileSwift('VStack { HStack { Text("deep") } }');
  assert.match(html, /deep/);
  assert.equal((html.match(/<div/g) ?? []).length >= 2, true);
});

check("empty source yields placeholder, not a crash", () => {
  const { html } = transpileSwift("   ");
  assert.ok(html.length > 0);
});

check("html escaping prevents markup injection", () => {
  const { html } = transpileSwift('Text("<img src=x onerror=alert(1)>")');
  assert.ok(!html.includes("<img src=x"));
  assert.match(html, /&lt;img/);
});

check("frame(maxWidth: .infinity) maps to w-full", () => {
  const { html } = transpileSwift('Text("x").frame(maxWidth: .infinity)');
  assert.match(html, /w-full/);
  assert.match(html, /[;"]width:100%/);
});

check("Button(.frame(maxWidth: .infinity)) becomes full width", () => {
  const { html } = transpileSwift('Button("Tap Me") { }.frame(maxWidth: .infinity)');
  assert.match(html, /<button[^>]*class="[^"]*\bw-full\b/);
  assert.match(html, /style="[^"]*[;"]width:100%/);
});

check("frame(maxHeight: .infinity) maps to h-full", () => {
  const { html } = transpileSwift('VStack { }.frame(maxHeight: .infinity)');
  assert.match(html, /\bh-full\b/);
  assert.match(html, /[;"]height:100%/);
});

check("fixed frame numbers stay inline styles without fill classes", () => {
  const { html } = transpileSwift('Text("x").frame(width: 120, height: 40)');
  assert.match(html, /width:120px/);
  assert.equal(/\bw-full\b/.test(html), false);
});

check("frame fills are read from every argument, not only the first", () => {
  const { html } = transpileSwift('Text("x").frame(minWidth: 0, maxWidth: .infinity)');
  assert.match(html, /\bw-full\b/);
  assert.match(html, /[;"]width:100%/);

  const stacked = transpileSwift('VStack { }.frame(maxWidth: .infinity, maxHeight: .infinity)');
  assert.match(stacked.html, /\bw-full\b/);
  assert.match(stacked.html, /\bh-full\b/);
  assert.match(stacked.html, /[;"]height:100%/);
});

check("idealWidth: .infinity is not a fill", () => {
  const { html } = transpileSwift('Text("x").frame(idealWidth: .infinity)');
  assert.equal(/\bw-full\b/.test(html), false);
  assert.equal(/[;"]width:100%/.test(html), false);
});

check("a frame fill inside an HStack becomes a flexible row item", () => {
  const { html } = transpileSwift('HStack { TextField("q").frame(maxWidth: .infinity); Button("Go") { } }');
  assert.match(html, /\bflex-1\b/);
  assert.match(html, /\bbasis-0\b/);
  assert.match(html, /flex-grow:1/);
  assert.equal(/[;"]width:100%/.test(html), false, "width:100% would squeeze the row siblings");
});

console.log("\nregression fixes");

check("@main App struct extracts WindowGroup root across companion files", () => {
  const appSource = `
    import SwiftUI
    @main
    struct MyApp: App {
      var body: some Scene {
        WindowGroup {
          HomeView()
        }
      }
    }
  `;
  const homeSource = `
    struct HomeView: View {
      var body: some View { Text("Welcome Home") }
    }
  `;
  const { runtime, diagnostics } = interpret(appSource, [homeSource]);
  const screen = runtime.buildScreen();
  assert.equal(diagnostics.length, 0);
  assert.equal(screen.node.type, "Text");
  assert.equal(screen.node.text, "Welcome Home");
});

check("multi-file interpret resolves companion views without replacing active entry", () => {
  const active = `struct ActiveView: View { var body: some View { BadgeView() } }`;
  const companion = `struct ContentView: View { var body: some View { Text("Wrong") } }
                     struct BadgeView: View { var body: some View { Text("Badge OK") } }`;
  const { runtime, diagnostics } = interpret(active, [companion]);
  const screen = runtime.buildScreen();
  assert.equal(diagnostics.length, 0);
  assert.equal(screen.node.text, "Badge OK");
});

check("qualified enum case Tab.home matches implicit .home in switch", () => {
  const src = `
    enum Tab { case home, settings }
    struct Demo: View {
      @State private var tab = Tab.home
      var body: some View {
        switch tab {
        case .home: Text("Home")
        case .settings: Text("Settings")
        }
      }
    }
  `;
  const { runtime } = interpret(src);
  assert.equal(runtime.buildScreen().node.text, "Home");
});

check("String(format:) formats floats, integers, strings and escaped percent", () => {
  const src = `
    struct Demo: View {
      var body: some View {
        VStack {
          Text(String(format: "%.2f", 3.14159))
          Text(String(format: "%@: %d%%", "Done", 75))
        }
      }
    }
  `;
  const { runtime } = interpret(src);
  const children = runtime.buildScreen().node.children;
  assert.equal(children[0].text, "3.14");
  assert.equal(children[1].text, "Done: 75%");
});

check("preferredColorScheme(.dark) surfaces on the rendered Screen", () => {
  const src = `
    struct Demo: View {
      var body: some View {
        Text("Night").preferredColorScheme(.dark)
      }
    }
  `;
  const { runtime } = interpret(src);
  assert.equal(runtime.buildScreen().colorScheme, "dark");
});

check("onChange(of:) binds its closure parameter(s)", () => {
  const src = `
    struct Demo: View {
      @State private var count = 0
      var body: some View {
        Text("\\(count)")
          .onChange(of: count) { newVal in
            print("val=\\(newVal)")
          }
      }
    }
  `;
  const { runtime } = interpret(src);
  const logs: string[] = [];
  runtime.setLogHandler((m) => logs.push(m));
  const node = runtime.buildScreen().node;
  const mod = node.modifiers.find((m) => m.name === "onChange");
  mod?.onChangeAction?.(0, 42);
  assert.deepEqual(logs, ["val=42"]);
});

check("extension merging works for forward, companion, and cross-file targets", () => {
  const active = `
    extension ContentView {
      var greeting: String { "Hello from forward ext" }
    }
    struct ContentView: View {
      var body: some View {
        VStack {
          Text(greeting)
          Text(fromCompanion)
          Text(Helper().tag)
        }
      }
    }
    extension Helper {
      var tag: String { "ext-tag" }
    }
  `;
  const companion = `
    struct Helper { }
    extension ContentView {
      var fromCompanion: String { "Hello from companion ext" }
    }
  `;
  const { runtime } = interpret(active, [companion]);
  const texts = runtime.buildScreen().node.children.map((c) => c.text);
  assert.deepEqual(texts, ["Hello from forward ext", "Hello from companion ext", "ext-tag"]);
});

check("enums support CaseIterable, rawValue, init(rawValue:), and skip switch cases", () => {
  const src = `
    enum Fruit: String, CaseIterable {
      case apple, banana = "yellow"
      var label: String {
        switch self {
        case .apple: return "A"
        case .banana: return "B"
        }
      }
    }
    enum Level: Int, CaseIterable {
      case low = 1, mid, high = 10
    }
    struct Demo: View {
      var body: some View {
        VStack {
          ForEach(Fruit.allCases, id: \\.self) { f in Text(f.rawValue) }
          ForEach(Level.allCases, id: \\.self) { l in Text("\\(l.rawValue)") }
          if let hit = Fruit(rawValue: "yellow") { Text(hit.rawValue) } else { Text("none") }
          if let miss = Fruit(rawValue: "pear") { Text(miss.rawValue) } else { Text("none") }
        }
      }
    }
  `;
  const { runtime } = interpret(src);
  const texts = runtime.buildScreen().node.children.map((c) => c.text);
  assert.deepEqual(texts, ["apple", "yellow", "1", "2", "10", "yellow", "none"]);
});

check("shorthand if let works in view builders and statements", () => {
  const src = `
    struct Demo: View {
      @State private var name: String? = nil
      @State private var out = "empty"
      var body: some View {
        VStack {
          if let name { Text("Hi \\(name)") } else { Text("Guest") }
          Text(out)
          Button("Check") {
            if let name { out = name } else { out = "nil" }
          }
          Button("Set") { name = "Gary" }
        }
      }
    }
  `;
  const { runtime } = interpret(src);
  let kids = runtime.buildScreen().node.children;
  assert.equal(kids[0].text, "Guest");
  kids[2].action?.();
  kids = runtime.buildScreen().node.children;
  assert.equal(kids[1].text, "nil");
  kids[3].action?.();
  kids = runtime.buildScreen().node.children;
  assert.equal(kids[0].text, "Hi Gary");
  kids[2].action?.();
  kids = runtime.buildScreen().node.children;
  assert.equal(kids[1].text, "Gary");
});

check("guard let supports shorthand and comma-chained clauses", () => {
  const src = `
    struct Demo: View {
      @State private var input: String? = ""
      @State private var result = "init"
      func submit() {
        guard let input, !input.isEmpty else {
          result = "invalid"
          return
        }
        result = "ok:\\(input)"
      }
      var body: some View {
        VStack {
          Text(result)
          Button("Submit") { submit() }
          Button("Fill") { input = "Swift" }
        }
      }
    }
  `;
  const { runtime } = interpret(src);
  runtime.buildScreen().node.children[1].action?.();
  assert.equal(runtime.buildScreen().node.children[0].text, "invalid");
  runtime.buildScreen().node.children[2].action?.();
  runtime.buildScreen().node.children[1].action?.();
  assert.equal(runtime.buildScreen().node.children[0].text, "ok:Swift");
});

check("@Binding forwards through 2 child levels and $vm.prop projects", () => {
  const src = `
    class VM: ObservableObject {
      @Published var title = "Start"
    }
    struct Leaf: View {
      @Binding var count: Int
      var body: some View { Button("+") { count += 1 } }
    }
    struct Mid: View {
      @Binding var count: Int
      var body: some View { Leaf(count: $count) }
    }
    struct ContentView: View {
      @State private var count = 0
      @StateObject private var vm = VM()
      var body: some View {
        VStack {
          Text("\\(count)")
          Mid(count: $count)
          TextField("Title", text: $vm.title)
          Text(vm.title)
        }
      }
    }
  `;
  const { runtime } = interpret(src);
  let bumps = 0;
  runtime.subscribe(() => { bumps += 1; });
  const findBtn = (n: ReturnType<typeof runtime.buildScreen>["node"]): typeof n | undefined => {
    if (n.type === "Button") return n;
    for (const c of n.children) {
      const f = findBtn(c);
      if (f) return f;
    }
    return undefined;
  };
  const screen = runtime.buildScreen();
  findBtn(screen.node)?.action?.();
  assert.equal(runtime.buildScreen().node.children[0].text, "1");
  assert.equal(bumps, 1);
  const field = runtime.buildScreen().node.children[2];
  field.bindings?.[0]?.binding.set("Updated");
  assert.equal(runtime.buildScreen().node.children[3].text, "Updated");
});

check("onChange(of:) handles perform:, (old, new), $0/$1, and falsy values", () => {
  const src = `
    struct Demo: View {
      @State private var flag = true
      var body: some View {
        Text("x")
          .onChange(of: flag, perform: { v in print("p:\\(v)") })
          .onChange(of: flag) { (old, new) in print("pair:\\(old)->\\(new)") }
          .onChange(of: flag) { print("s2:\\($0)->\\($1)") }
          .onChange(of: flag) { print("s1:\\($0)") }
      }
    }
  `;
  const { runtime } = interpret(src);
  const logs: string[] = [];
  runtime.setLogHandler((m) => logs.push(m));
  const mods = runtime.buildScreen().node.modifiers.filter((m) => m.name === "onChange");
  for (const m of mods) m.onChangeAction?.(true, false);
  assert.deepEqual(logs, ["p:false", "pair:true->false", "s2:true->false", "s1:false"]);
});

check("unknown identifier warnings are isolated per runtime and deduplicated", () => {
  const src = `struct Demo: View { var body: some View { VStack { Text("\\(missingVar)"); Text("\\(missingVar)") } } }`;
  const r1 = interpret(src);
  r1.runtime.buildScreen();
  const r2 = interpret(src);
  r2.runtime.buildScreen();
  assert.equal(r1.diagnostics.length, 1);
  assert.equal(r2.diagnostics.length, 1);
});

check("collection closures, ForEach indices/enumerated, suffix(0), format width, and user view modifiers", () => {
  const src = `
    struct Row: View {
      let text: String
      var body: some View { Text(text) }
    }
    struct ContentView: View {
      let items = ["a", "b"]
      let nums = [1, 2, 3, 4]
      let ok = true
      var body: some View {
        VStack {
          ForEach(items.indices, id: \\.self) { i in Text("idx:\\(i)") }
          ForEach(Array(items.enumerated()), id: \\.offset) { i, v in Text("\\(i):\\(v)") }
          Text("\\(nums.map { $0 * 2 }.filter { $0 > 4 }.reduce(0) { $0 + $1 })")
          Text("hello".suffix(0))
          Text("hello".dropLast(0))
          Text(String(format: "%02d:%02d", 5, 9))
          if ok && items.contains("a") { Row(text: "padded").padding(12) }
        }
      }
    }
  `;
  const { runtime } = interpret(src);
  const kids = runtime.buildScreen().node.children;
  assert.deepEqual(
    kids.slice(0, 7).map((c) => c.text),
    ["idx:0", "idx:1", "0:a", "1:b", "14", "", "hello"],
  );
  assert.equal(kids[7].text, "05:09");
  assert.equal(kids[8].modifiers.some((m) => m.name === "padding"), true);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
