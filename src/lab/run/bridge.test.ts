// The Python side of the runner (sandbox/bridge.py) on the python3 of this machine: what a program meets as `problem`
// and `lab`, and what becomes of its answer, its output and its errors. The browser's Python runs it in /code-check/.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { LIMITS } from './limits.ts';
import bridge from './sandbox/bridge.py?raw';

/** Stands in for JavaScript: `pyodide.ffi`, the typed arrays, and the functions python.js hands to a run. */
const HARNESS = `
import asyncio, json, sys, types
from array import array

ffi = types.ModuleType("pyodide.ffi")
ffi.to_js = list
sys.modules["pyodide"], sys.modules["pyodide.ffi"] = types.ModuleType("pyodide"), ffi

class Ints:
    def __init__(self, cells):
        self.cells = array("i", cells)
    def to_py(self):
        return memoryview(self.cells)

bridge, limits, source, start = json.load(sys.stdin)
own = sys.stdout, sys.stderr
said = []

def log(level, text):
    said.append([level, text])
    return sum(1 for line in said if line[0] in ("log", "warn", "error")) < limits["logLines"]

tools = types.SimpleNamespace(
    maxCells=20,
    lineChars=limits["logLineChars"],
    log=log,
    report=lambda cells: said.append(["report", cells]),
    done=lambda cells: said.append(["done", cells]),
    failed=lambda message, line, column, hint: said.append(["failed", message, line, column, hint]),
)
fields = dict(name="T", rules="xtw", unit=1, objective="distance", n=2, capacity=9, vehicles=None, demand=[0, 1, 2])
loop = asyncio.new_event_loop()
asyncio.set_event_loop(loop)
space = {"__name__": "bridge"}
exec(compile(bridge, "bridge.py", "exec"), space)
run = space["Run"](source, json.dumps(fields), Ints([0, 1, 2, 1, 0, 3, 2, 3, 0]), tools)
pending = run.start(7, 60_000, None if start is None else Ints(start))
if pending is not None:
    loop.run_until_complete(run.finish(pending))
sys.stdout, sys.stderr = own
json.dump(said, sys.stdout)
`;

/** What the runner is told, in order: ["log", text], ["report", cells], ["done", cells], ["failed", message, line, column, hint]. */
type Said = [string, ...unknown[]];

function execute(source: string, start: number[] | null = null): Said[] {
  const input = JSON.stringify([bridge, LIMITS, source, start]);
  const { status, stdout, stderr } = spawnSync('python3', ['-I', '-X', 'utf8', '-c', HARNESS], {
    input,
    encoding: 'utf8',
    maxBuffer: 1e8,
  });
  if (status !== 0) throw new Error(stderr);
  return JSON.parse(stdout) as Said[];
}

function failure(source: string): { message: unknown; line: unknown; column: unknown; hint: unknown; log: string } {
  const said = execute(source);
  const [what, message, line, column, hint] = said.at(-1) as Said;
  if (what !== 'failed') throw new Error(`it did not fail: ${JSON.stringify(said)}`);
  return {
    message,
    line,
    column,
    hint,
    log: said
      .filter(([kind]) => kind === 'error')
      .map(([, text]) => text)
      .join('\n'),
  };
}

// Places in a line came with 3.11; the browser has 3.14.
const missing = spawnSync('python3', ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 11))']).status !== 0;

describe.skipIf(missing)(missing ? 'skipped: python3 3.11 or later is not on the PATH' : 'the Python bridge', () => {
  it('hands over the problem, reports and the answer', () => {
    const source = `
def solve(problem, lab):
    print(problem.n, problem["n"], problem.d[1][2], problem.matrix[5], problem.vehicles, problem.demand)
    print(problem)
    lab.report(([1.0], (2,)))
    yield [2, 1]
    yield {}
    yield range(1, 3)
`;
    expect(execute(source)).toEqual([
      ['log', '2 2 3 3 None [0, 1, 2]'],
      ['log', "<Problem T: 2 customers, capacity 9, objective 'distance'>"],
      ['report', [1, 1, 1, 2]],
      ['done', [2, 2, 1, 0, 2, 1, 2]],
    ]);
  });

  it('hands over the start, the clock and random numbers that can be repeated', () => {
    const source = `
def solve(problem, lab):
    print(0 <= lab.random() < 1, lab.random(), 59 < lab.time_left() <= 60)
    lab.start[1].append(2)
    return lab.start
`;
    const [first, second] = [execute(source, [1, 1, 0]), execute(source, [1, 1, 0])];
    expect(first).toEqual(second);
    expect(first).toEqual([
      ['log', expect.stringMatching(/^True 0\.\d+ True$/)],
      ['done', [1, 1, 1, 2]],
    ]);
  });

  it('waits for an async solve, and says what a lost task said', () => {
    const source = `
import asyncio

async def lost():
    raise ValueError("on its own")

async def solve(problem, lab):
    task = asyncio.ensure_future(lost())
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    del task
    return [[1]]
`;
    expect(execute(source)).toEqual([
      ['error', expect.stringMatching(/line 5, in lost[\s\S]*ValueError: on its own/)],
      ['done', [1, 1]],
    ]);
  });

  it('passes output on line by line, the last one too', () => {
    const source = `
import sys
print("a", "b", sep="\\n")
print("half", end="")
print("careful", file=sys.stderr)

def solve(problem, lab):
    print(" of it\\n\\n안녕하세요", end="")
    return []
`;
    expect(execute(source)).toEqual([
      ['log', 'a'],
      ['log', 'b'],
      ['warn', 'careful'],
      ['log', 'half of it'],
      ['log', ''],
      ['log', '안녕하세요'],
      ['done', []],
    ]);
  });

  it('stops passing output on when the log is full', () => {
    const lines = execute('def solve(problem, lab):\n    for k in range(100_000):\n        print(k)\n    return []\n');
    expect(lines).toHaveLength(LIMITS.logLines + 1);
    const text = execute('def solve(problem, lab):\n    print("x" * 10_000_000, end="")\n    return []\n');
    expect(text.map(([kind]) => kind)).toEqual(['log', 'done']);
  });

  it.each([
    ['def solve(problem, lab):\n    x = 1\n    y = = 2\n', 'SyntaxError: invalid syntax', 3, 9],
    ['def solve(problem, lab):\n    x = 1\n  y = 2\n', /^IndentationError: unindent does not match/, 3, 8],
    ['def solve(problem, lab):\n    return 1 / 0\n', 'ZeroDivisionError: division by zero', 2, 12],
    ['nothing()\n', "NameError: name 'nothing' is not defined", 1, 1],
    ['def solve(problem, lab):\n    raise SystemExit(3)\n', 'SystemExit: 3', 2, 5],
    ['def solve(problem, lab):\n    raise KeyboardInterrupt\n', 'KeyboardInterrupt', 2, 5],
    ['async def solve(problem, lab):\n    raise ValueError("no")\n', 'ValueError: no', 2, 5],
    [
      'class Odd(Exception):\n    def __str__(self):\n        raise ValueError\n\ndef solve(problem, lab):\n    raise Odd\n',
      /^solver\.Odd: <exception str\(\) failed>$/,
      6,
      5,
    ],
  ])('places an error in the program’s own text: %j', (source, message, line, column) => {
    const failed = failure(source);
    expect(failed.message).toEqual(typeof message === 'string' ? message : expect.stringMatching(message));
    expect([failed.line, failed.column]).toEqual([line, column]);
  });

  it('shows the way to an error through the program, and nothing of the runner', () => {
    const source = `
def cost(route):
    try:
        return 1 / len(route)
    except ZeroDivisionError as error:
        raise ValueError("an empty route") from error

def solve(problem, lab):
    return cost([])
`;
    const { message, line, log } = failure(source);
    expect([message, line]).toEqual(['ValueError: an empty route', 6]);
    expect(log).toMatch(
      /line 4, in cost\n {4}return 1 \/ len\(route\)[\s\S]*direct cause[\s\S]*line 9, in solve[\s\S]*line 6, in cost/
    );
    expect(log).not.toContain('bridge.py');
  });

  it.each([
    ['def main():\n    pass\n', 'no-solve', /defines no function solve/],
    ['solve = 7\n', 'no-solve', /defines no function solve/],
    ['def solve(problem, lab):\n    pass\n', 'no-routes', /solve returned None, not a list of routes/],
    ['def solve(problem, lab):\n    return "12"\n', 'no-routes', /returned the text '12', not a list of routes/],
    ['def solve(problem, lab):\n    return [1]\n', 'no-routes', /a list whose entry 0 is 1, not a route/],
    [
      'def solve(problem, lab):\n    return [[1, "2"]]\n',
      'no-routes',
      /routes\[0\]\[1\] is the text '2', not a customer/,
    ],
    ['def solve(problem, lab):\n    return [[True]]\n', 'no-routes', /routes\[0\]\[0\] is True, not a customer/],
    ['def solve(problem, lab):\n    return [[1.5]]\n', 'no-routes', /routes\[0\]\[0\] is 1.5, not a customer/],
    ['def solve(problem, lab):\n    return [[1, 2]] * 9\n', 'no-routes', /returned more than 20 numbers/],
    [
      'import itertools\ndef solve(problem, lab):\n    return [itertools.count()]\n',
      'no-routes',
      /returned more than 20 numbers/,
    ],
    ['import no_such_package\n', 'no-package', /No module named 'no_such_package'/],
    ['def solve(problem, lab):\n    return solve(problem, lab)\n', 'too-deep', /^RecursionError: /],
    ['def solve(problem, lab):\n    raise MemoryError\n', 'crashed', /^MemoryError/],
    [
      'def solve(problem, lab):\n    lab.report([[None]])\n',
      'bad-report',
      /lab\.report got a list in which routes\[0\]\[0\] is None/,
    ],
    ['def solve(problem, lab):\n    lab.report([[1, 2]] * 9)\n', 'bad-report', /lab\.report got more than 20 numbers/],
    ['def solve(problem):\n    return []\n', 'no-solve', /takes 1 positional argument but 2 were given/],
    // The program's own mistake, with a line that says where.
    ['def solve(problem, lab):\n    return solve(problem)\n', null, /missing 1 required positional argument/],
  ])('says what is wrong, with a hint when it is a common mistake: %j', (source, hint, message) => {
    const failed = failure(source);
    expect(failed.message).toMatch(message);
    expect(failed.hint).toBe(hint);
  });
});
