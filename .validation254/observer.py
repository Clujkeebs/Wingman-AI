"""Serial XCTest observer. Untrusted runner strings never become output fields."""
from collections import Counter
from urllib.parse import unquote
import hashlib
import json
from pathlib import Path
import re
import subprocess

SMOKE = 'ComposerTests.testK01K02K03K08NativeEditorSelectionAndRepeat'
_CASES = Path(__file__).with_name("cases.json").read_bytes()
if hashlib.sha256(_CASES).hexdigest() != "10fcee52a3bbfcf91bae95fe122069df1243bf8a40be13b41b02c2452df52d9d":
    raise ValueError("invalid inventory")
ALL, REQUIRED = (frozenset(json.loads(_CASES)[key]) for key in ("cases", "required"))
if len(ALL) != 338 or len(REQUIRED) != 17 or not REQUIRED <= ALL or SMOKE not in ALL:
    raise ValueError("invalid census")

CASE = re.compile(r"Test Case '-\[WingmanTests\.(\w+) (test\w+)\]' (started|passed|failed|skipped)(?: \([\d.]+ seconds?\))?\.?")
SUITE = re.compile(r"Test Suite '([\w. ]+)' (started|passed|failed)(?: at [\d. :+\-]+)?\.?")
TOTAL = re.compile(r"Executed (\d{1,7}) tests?, with (?:(\d{1,7}) (?:tests? )?skipped and )?(\d{1,7}) failures?(?: \((\d{1,7}) unexpected\))?(?: in [\d.]+(?: \([\d.]+\))? seconds?)?\.?")
END = re.compile(r"\*\* TEST (?:EXECUTE )?(SUCCEEDED|FAILED) \*\*")
LOC = re.compile(r"(?:^|/)[\w-]+\.swift:(\d{1,7})(?::\d+)?: (?:fatal )?error:")
PREFIX = re.compile(r"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{6}[+-]\d{4} Wingman\[\d+:(?=Test Case )")
# Evidence categories, not diagnoses. Fixed vocabulary, bounded even for long/repeated stderr.
HINTS = {k: re.compile(v, re.I) for k, v in {
    "destination-timeout": r"timed out waiting for .{0,100}destination|destination.{0,80}(?:not ready|timed out)",
    "destination-ineligible": r"(?:unable to find|ineligible|unavailable|no available).{0,70}destination|found no destinations|device is busy",
    "runtime-unavailable": r"(?:iOS [\d.]+|runtime|platform).{0,80}(?:not installed|not available|missing|unavailable|unsupported)|unable to find a runtime",
    "invalid-runner": r"(?:invalid|unable to read|could not read|does not exist|failed to load).{0,100}xctestrun|xctestrun.{0,100}(?:invalid|not found|missing)",
    "architecture": r"incompatible architecture|wrong architecture|no suitable image found|mach-o file, but|bad CPU type",
    "simulator-service": r"CoreSimulatorService|SimErrorDomain|unable to boot|failed to boot|SpringBoard",
    "install": r"(?:failed|unable|could not) to install|could not install|MIInstallerErrorDomain|IXUserPresentableErrorDomain|installation failed",
    "host-launch": r"test host|testhost|failed to launch|could not launch|unable to launch|early unexpected exit|FBSOpenApplication|failed to open application|RBSRequestErrorDomain",
    "loader": r"dyld.{0,60}(?:symbol|library)|library not loaded|image not found|bundle.{0,100}couldn.t be loaded",
    "code-signature": r"not signed|resource envelope|sealed resource|code sign(?:ature|ing)|no cdhash|not valid for use in process|invalid signature",
    "runtime-link": r"llama\.framework|libllama\.",
    "debug-link": r"Wingman\.debug\.dylib|__preview\.dylib",
    "test-link": r"XCTest\.framework|libXCTest|XCTestCore\.framework",
    "missing-swift": r"library not loaded:.{0,160}libswift",
    "missing-embedded": r"library not loaded:.{0,80}@(rpath|executable_path|loader_path)",
    "missing-system": r"library not loaded:.{0,80}/System/Library/",
    "missing-usr-lib": r"library not loaded:.{0,80}/usr/lib/",
    "missing-testkit": r"library not loaded:.{0,250}(XCTest|Testing|XCTAutomation|XCTDaemon)",
    "missing-debug": r"library not loaded:.{0,200}debug\.dylib",
    "invalid-image": r"invalid code signature|image not valid|unsigned|unsealed|bad signature",
    "dyld-missing": r"library not loaded|image not found|no such file",
    "missing-symbol": r"symbol not found|dyld.{0,40}missing symbol",
    "test-manager": r"testmanagerd|test runner|IDETestOperationsObserverErrorDomain|test process|failed to establish communication",
    "storage": r"no space left on device|out of disk space",
    "timeout": r"timed out|time[d ]?out while",
    "packages": r"could not resolve package|failed downloading|checksum of downloaded artifact",
    "tool-error": r"xcodebuild: error:|testing failed:|error domain=|NSUnderlyingError",
}.items()}

# Only public platform or pinned dependency identifiers, never paths or arbitrary names.
for framework in ("FoundationXML","FoundationModels","AlarmKit","SwiftUI","AppIntents",
                  "XCTest","CryptoKit","Charts","DeveloperToolsSupport","WidgetKit",
                  "llama","UIKit","SwiftData","VisionKit","Speech","CoreML","CoreAudioTypes",
                  "SwiftUICore","CoreImage","CoreMedia","CoreGraphics","Vision","CoreLocation",
                  "swift_Concurrency","swiftCore","swiftObservation","swiftSynchronization",
                  "swift_StringProcessing","swift_RegexParser","swiftCompatibility",
                  "swiftFoundation","swiftDistributed",
                  "swiftsimd","swiftCoreAudio","swiftXPC","swiftDarwin","swiftCoreImage",
                  "swiftOSLog","swift_Observation","swiftos","swiftMetal","swiftAccelerate"):
    HINTS["dependency-"+framework]=re.compile(r"library not loaded:.{0,320}(?:/|lib)"+re.escape(framework)+r"\b",re.I)

def labels(text):
    return {k for k, pattern in HINTS.items() if pattern.search(text[:8192])}

def receipt(stage, **data):
    print(json.dumps(dict(stage=stage, **data), sort_keys=True, separators=(',', ':')), flush=True)

def case_counts(data):
    seen, expected = Counter(), ALL
    nodes = [(n, "") for n in data["testNodes"]]
    while nodes:
        node, suite = nodes.pop()
        kind = node["nodeType"]
        if node.get("result") in ("Failed", "Skipped", "Expected Failure"):
            raise ValueError
        if kind == "Test Suite":
            suite = node["name"].split(".")[-1]
        if kind == "Test Case":
            if node.get("result") != "Passed":
                raise ValueError
            key = None
            for raw in [node.get("nodeIdentifier", ""), node.get("nodeIdentifierURL", ""), suite + "/" + node.get("name", "")]:
                match = re.search(r"(\w+)[./](test\w+)(?:\(\))?/?$", unquote(raw))
                if match and match[1] + "." + match[2] in expected:
                    key = match[1] + "." + match[2]
                    break
            if not key:
                raise ValueError
            seen[key] += 1
        nodes.extend((n, suite) for n in node.get("children", []))
    return seen

def inspect_bundle(path, early, invoke=subprocess.run):
    """Supplementary evidence only. No pass or start is ever inferred from test nodes."""
    exists = path.exists()
    usable = path.is_dir() and not path.is_symlink()
    out = {"exists": exists, "tests": "not-requested", "summary": "not-requested",
           "contradiction": False, "hints": [], "failedKnown": []}
    if not exists:
        return out
    if not usable:
        out["tests"] = "invalid-bundle"
        return out
    hints, failed = set(), set()
    for kind in (("tests", "summary") if early else ("tests",)):
        try:
            p = invoke(["xcrun", "xcresulttool", "get", "test-results", kind, "--path", str(path)],
                       capture_output=True, timeout=15, check=False)
            if p.returncode:
                out[kind] = "tool-error"
                out[kind + "Exit"] = p.returncode
                hints.update(labels(p.stderr[:8192].decode(errors="replace")))
                continue
            if len(p.stdout) > 16 * 1024 * 1024:
                out[kind] = "oversize"
                continue
            doc = json.loads(p.stdout)
            key = "testNodes" if kind == "tests" else "testFailures"
            if not isinstance(doc, dict) or not isinstance(doc.get(key), list):
                raise ValueError
            nodes = list(doc[key])
            out[kind] = "parsed" if nodes else "empty"
            while nodes:
                node = nodes.pop()
                if not isinstance(node, dict) or not isinstance(node.get("children", []), list):
                    raise ValueError
                if kind == "tests" and not isinstance(node.get("nodeType"), str):
                    raise ValueError
                if kind == "summary" and not isinstance(node.get("failureText"),str):
                    raise ValueError
                nodes.extend(node.get("children", []))
                if early:
                    for field in ("failureText", "message", "name"):
                        if isinstance(node.get(field), str):
                            hints.update(labels(node[field]))
                if node.get("result") in ("Failed", "Skipped", "Expected Failure", "Failure"):
                    out["contradiction"] = True
                    name = ".".join(str(node.get("nodeIdentifier", "")).removesuffix("()").split("/")[-2:])
                    if name in ALL:
                        failed.add(name)
            if kind == "tests":
                try:
                    seen = case_counts(doc)
                    out["caseRecords"] = sum(seen.values())
                    out["uniqueRecords"] = len(seen)
                    out["completeSmoke"] = seen == Counter([SMOKE])
                    out["completeFull"] = seen == Counter(ALL)
                    out["requiredPasses"] = len([k for k in REQUIRED if seen[k] == 1])
                    out["missingFull"] = sorted(ALL-set(seen))[:4] if len(seen)>1 else []
                except (ValueError, TypeError, KeyError, AttributeError):
                    out["invalidCaseRecords"] = True
        except subprocess.TimeoutExpired:
            out[kind] = "timeout"
        except OSError:
            out[kind] = "unavailable"
        except (ValueError, TypeError, RecursionError, subprocess.SubprocessError):
            out[kind] = "malformed"
    out["hints"], out["failedKnown"] = sorted(hints), sorted(failed)[:4]
    return out

class Observer:
    def __init__(self, mode):
        if mode not in ("smoke", "full"):
            raise ValueError("invalid mode")
        self.mode = mode
        self.expected = {SMOKE} if mode == "smoke" else ALL
        self.required = {SMOKE} if mode == "smoke" else REQUIRED
        self.top = {"All tests", "Selected tests"} if mode == "smoke" else {"All tests"}
        self.started, self.terminal = Counter(), Counter()
        self.outcomes, self.issues, self.hints = {}, set(), {}
        self.active = self.first = self.line = self.last = self.suite = None
        self.lines = self.success = 0
        self.totals = []
        self.done = False

    def problem(self, label, name=None):
        self.issues.add(label)
        if self.first is None:
            self.first = {"code": label, "case": name if name in ALL else self.active}

    def consume(self, raw):
        self.lines += 1
        line = PREFIX.sub("", re.sub(r"\x1b\[[\d;]*m", "", raw).strip())
        # A suite banner alone gives no evidence the host actually ran a test.
        if not self.started:
            for label in labels(line):
                self.hints.setdefault(label, self.lines)
        # A simulator diagnostic can be spliced immediately before or
        # after stdout from XCTest. Split only on complete XCTest records.
        # Preserve both surrounding fragments for failure and leak checks.
        if "Test Case '-[WingmanTests." in line and not CASE.fullmatch(line):
            event = CASE.search(line)
            if event:
                for part in (line[:event.start()],event.group(0),line[event.end():]):
                    if part.strip():
                        self.consume(part)
                return
        event = CASE.fullmatch(line)
        if event:
            name, state = event[1] + "." + event[2], event[3]
            if name not in self.expected:
                self.problem("unexpected-case", name)
                return
            if self.done or self.success:
                self.problem("late-event", name)
            if state == "started":
                self.started[name] += 1
                if self.active or self.started[name] != 1:
                    self.problem("repeat-or-overlap", name)
                self.active = name
                if sum(self.started.values()) == 1:
                    receipt(self.mode + "-host", evidence="first-named-start", case=name)
            else:
                self.terminal[name] += 1
                if self.active != name or self.started[name] != 1 or self.terminal[name] != 1:
                    self.problem("terminal-without-single-start", name)
                if state != "passed":
                    self.problem(state, name)
                self.outcomes[name] = state
                self.active, self.last = None, name
            return
        suite = SUITE.fullmatch(line)
        if suite:
            self.suite = suite[1] if suite[1] in self.top else None
            self.done |= bool(self.suite and suite[2] == "passed")
            if suite[2] == "failed":
                self.problem("failed-suite")
            return
        total = TOTAL.fullmatch(line)
        if total:
            if any(int(s or 0) for s in total.groups()[1:]):
                self.problem("summary-errors")
            if self.suite and self.done:
                self.totals.append(int(total[1]))
            return
        end = END.fullmatch(line)
        if end:
            if end[1] != "SUCCEEDED":
                self.problem("failed-marker")
            else:
                self.success += 1
            return
        loc = LOC.search(line)
        if loc:
            self.line = self.line or int(loc[1])
            self.problem("swift-error")
        if re.search(r"Test Case .* (?:failed|skipped)\b|Test skipped|\b[1-9]\d* (?:tests? )?skipped|TEST (?:EXECUTE )?FAILED", line):
            self.problem("unparsed-failure")
        if re.search(r"test case .*(?:exceeded|timed out)|timed out waiting|execution time allowance|test timeout|execution time limit|test runner (?:exited|crashed|interrupted)|test session.*(?:interrupted|cancelled)|lost connection to testmanagerd|early unexpected exit|crashed in|restarting after unexpected exit|testing was cancelled|failed to boot|unable to find a destination|simulator device failed to launch|failed to install the app", line, re.I):
            self.problem("interrupted-or-timeout")

    def disposition(self, key):
        if not self.started[key]:
            return "unobserved"
        if self.started[key] != 1 or self.terminal[key] > 1:
            return "invalid"
        return self.outcomes.get(key, "unfinished")

    def finish(self, status, bundle):
        if not self.started:
            self.problem("zero-observed-starts")
            receipt(self.mode + "-host", evidence="unobserved", rootCause="unknown",
                    hints=self.hints or {}, bundleHints=bundle["hints"])
        if status:
            self.problem("process-exit")
        if self.active:
            self.problem("unfinished")
        if self.success != 1 or self.totals != [len(self.expected)]:
            self.problem("missing-or-mismatched-completion")
        bad = sorted(n for n in self.expected if self.disposition(n) != "passed")
        if bad:
            self.problem("missing-clean-pass", bad[0])
        if bundle["contradiction"]:
            self.problem("bundle-reports-failure")
        if not bundle["exists"] or bundle["tests"] != "parsed":
            self.problem("bundle-not-verifiable")
        report = dict(mode=self.mode, exit=status, lines=self.lines, starts=sum(self.started.values()),
                      distinct=len(self.started), passes=len(self.expected)-len(bad), expected=len(self.expected),
                      firstProblem=self.first, issues=sorted(self.issues), incomplete=bad[:5],
                      active=self.active, last=self.last, sourceLine=self.line,
                      required={k:self.disposition(k) for k in sorted(self.required)},
                      totals=self.totals[:4], markers=self.success, bundle=bundle)
        receipt(self.mode + "-result", **report)
        return (status if status > 0 else 128-status) if status else int(bool(self.issues))
