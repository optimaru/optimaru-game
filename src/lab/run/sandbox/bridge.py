"""The Python side of the Lab's runner (python.js loads this file into every fresh interpreter).

It is what a visitor's program meets as `problem` and `lab`, and it brings the program's result, its output and its
errors back to JavaScript. The names mirror the JavaScript interface: see docs/lab-code-runner.md.
"""

import asyncio
import io
import json
import linecache
import random
import sys
import time
import traceback
import types
from array import array
from itertools import islice

from pyodide.ffi import to_js

# What programs import first. Loading these here, before the clock starts, keeps it out of their time.
import bisect, collections, copy, dataclasses, functools, heapq, math, operator, statistics, typing  # noqa: E401, F401

PROGRAM = "solver.py"  # the program's name in tracebacks
LARGE = 2001  # nodes from which the matrix stays in compact arrays (a list of ints is five times the size)


class Problem:
    """An instance under its rules, as plain data. Node 0 is the depot; the customers are 1..n."""

    def __init__(self, fields, matrix):
        self.__dict__.update(fields)
        nodes = self.n + 1
        # A copy of the flat, row-major matrix, and its rows: d[i][j] is the distance and the travel time from i to j.
        self.matrix = matrix.tolist() if nodes <= LARGE else array("i", matrix.tobytes())
        self.d = [self.matrix[i * nodes : (i + 1) * nodes] for i in range(nodes)]

    def __getitem__(self, name):
        """problem["n"] is problem.n."""
        return self.__dict__[name]

    def __repr__(self):
        fleet = "" if self.vehicles is None else f", at most {self.vehicles} routes"
        return f"<Problem {self.name}: {self.n} customers, capacity {self.capacity}{fleet}, objective {self.objective!r}>"


class Lab:
    """What a program can ask of the Lab while it runs."""

    def __init__(self, seed, milliseconds, start, send):
        self._deadline = time.perf_counter() + milliseconds / 1000
        self._send = send
        #: The answer to start from, or None.
        self.start = start
        #: A uniform random number in [0, 1), the same series for the same seed.
        self.random = random.Random(seed).random

    def report(self, routes):
        """Hands over a better answer while the search goes on."""
        self._send(to_js(pack(routes, "lab.report got")))

    def time_left(self):
        """The seconds until the program is stopped."""
        return max(0.0, self._deadline - time.perf_counter())


# ---------------------------------------------------------------------------------------------------------------
# Answers: for every route its length, then its customers, in one array of 32-bit integers.

max_cells = 0


def named(value):
    text = repr(value) if value is None or isinstance(value, (bool, int, float, str)) else ""
    if text and len(text) <= 40:
        return f"the text {text}" if isinstance(value, str) else text
    kind = type(value).__name__
    return f"{'an' if kind[0] in 'aeiou' else 'a'} {kind}"


def listed(value):
    return hasattr(value, "__iter__") and not isinstance(value, (str, bytes, bytearray))


def customer_number(value):
    """The value as an int, or None when it is no whole number that fits."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return None
    return int(value) if abs(value) < 2**31 and value == int(value) else None


def pack(routes, what):
    """Turns routes into that array. Raises a TypeError that says what is wrong and where."""
    if not listed(routes):
        raise TypeError(f"{what} {named(routes)}, not a list of routes")
    cells = array("i")
    for r, route in enumerate(routes):
        if not listed(route):
            raise TypeError(f"{what} a list whose entry {r} is {named(route)}, not a route (a list of customers)")
        route = list(islice(route, max_cells + 1))
        for c, value in enumerate(route):
            if type(value) is not int or not 0 <= value <= max_cells:
                number = customer_number(value)
                if number is None:
                    raise TypeError(f"{what} a list in which routes[{r}][{c}] is {named(value)}, not a customer number")
                route[c] = number
        cells.append(len(route))
        cells.extend(route)
        if len(cells) > max_cells:
            raise ValueError(f"{what} more than {max_cells:,} numbers")
    return cells


def unpack(cells):
    """The way back, for the answer a program starts from."""
    routes, at = [], 0
    while at < len(cells):
        end = at + 1 + cells[at]
        routes.append(cells[at + 1 : end])
        at = end
    return routes


# ---------------------------------------------------------------------------------------------------------------
# print


class Output(io.TextIOBase):
    """Sends text to the log line by line. An unfinished last line follows when the program ends."""

    def __init__(self, log, level, line_chars):
        self.log, self.level, self.line_chars = log, level, line_chars
        self.rest = ""
        self.full = False

    def writable(self):
        return True

    def write(self, text):
        if self.full:
            return len(text)
        *lines, self.rest = (self.rest + text).split("\n")
        if len(self.rest) > self.line_chars:
            lines.append(self.rest)
            self.rest = ""
        for line in lines:
            if not self.log(self.level, line):  # the log is full
                self.full, self.rest = True, ""
                break
        return len(text)

    def finish(self):
        if self.rest:
            self.write("\n")


# ---------------------------------------------------------------------------------------------------------------
# Errors


def describe(error):
    """An exception as the page shows it: (message, line, column, trace), the trace cut to the program's own frames."""
    report = traceback.TracebackException(type(error), error, error.__traceback__, compact=True)
    seen = report
    while seen is not None:
        seen.stack = traceback.StackSummary.from_list([frame for frame in seen.stack if frame.filename == PROGRAM])
        seen = seen.__cause__ or seen.__context__
    if isinstance(error, SyntaxError) and error.filename == PROGRAM:
        message = f"{type(error).__name__}: {error.msg}"
        line, column = error.lineno, error.offset
    else:
        message = "".join(report.format_exception_only()).strip()
        last = report.stack[-1] if report.stack else None
        line = last.lineno if last else None
        column = last.colno + 1 if last and last.colno is not None else None
    return message, line, column, "".join(report.format()).rstrip()


def hint_for(error, message, line):
    """The code of what to do about it (../hints.ts), for the mistakes that are easy to recognize."""
    if message.startswith(("TypeError: lab.report got ", "ValueError: lab.report got ")):
        return "bad-report"
    # Called from here, with the problem and the lab: solve takes something else.
    if line is None and message.startswith("TypeError: solve() "):
        return "no-solve"
    codes = {ModuleNotFoundError: "no-package", RecursionError: "too-deep", MemoryError: "crashed"}
    return next((code for kind, code in codes.items() if isinstance(error, kind)), None)


def last_error():
    """The exception that left Python by way of JavaScript (a callback, a promise nobody waits for), as JSON."""
    error = getattr(sys, "last_exc", None)
    if error is None:
        return "{}"
    message, line, column, _ = describe(error)
    return json.dumps({"message": message, "line": line, "column": column, "hint": hint_for(error, message, line)})


# ---------------------------------------------------------------------------------------------------------------
# A run


class Run:
    """One program, from its text to its end. JavaScript calls start(), and finish() when it returned an awaitable."""

    def __init__(self, source, fields, matrix, tools):
        global max_cells
        max_cells = tools.maxCells
        self.source = source.removeprefix("\ufeff")
        self.problem = Problem(json.loads(fields), matrix.to_py())
        self.tools = tools
        self.out = sys.stdout = Output(tools.log, "log", tools.lineChars)
        self.err = sys.stderr = Output(tools.log, "warn", tools.lineChars)
        asyncio.get_event_loop().set_exception_handler(self.lost)

    def start(self, seed, milliseconds, start):
        """Runs the program. Returns None when it has ended, or what solve returned when that must be awaited."""
        lab = Lab(seed, milliseconds, None if start is None else unpack(start.to_py().tolist()), self.tools.report)
        try:
            lines = self.source.splitlines(keepends=True)
            linecache.cache[PROGRAM] = (len(self.source), None, lines, PROGRAM)
            module = types.ModuleType("solver")
            module.__file__ = PROGRAM
            sys.modules["solver"] = module
            exec(compile(self.source, PROGRAM, "exec", dont_inherit=True), module.__dict__)
            solve = getattr(module, "solve", None)
            if not callable(solve):
                return self.failed("the program defines no function solve(problem, lab)", hint="no-solve")
            result = solve(self.problem, lab)
        except BaseException as error:
            return self.raised(error)
        if hasattr(result, "__await__"):
            return result
        return self.ended(result)

    async def finish(self, result):
        try:
            result = await result
        except BaseException as error:
            return self.raised(error)
        return self.ended(result)

    def ended(self, result):
        try:
            cells = pack(result, "solve returned")
        except BaseException as error:
            message, line, column, _ = describe(error)
            return self.failed(message, line, column, "no-routes")
        self.flush()
        self.tools.done(to_js(cells))

    def raised(self, error):
        message, line, column, trace = describe(error)
        self.flush()
        self.tools.log("error", trace)
        self.failed(message, line, column, hint_for(error, message, line))

    def lost(self, loop, context):
        """An exception in a task that nobody awaits. The way of asyncio: say so, and go on."""
        error = context.get("exception")
        self.tools.log("error", describe(error)[3] if error else str(context.get("message")))

    def failed(self, message, line=None, column=None, hint=None):
        self.flush()
        self.tools.failed(message, line, column, hint)

    def flush(self):
        self.out.finish()
        self.err.finish()
