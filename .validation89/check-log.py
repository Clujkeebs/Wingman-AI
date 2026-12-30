"""Private raw logs, public structural diagnostics. Never forward arbitrary runner text."""
import collections
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time

required="""testLocalSecondMessageQueuesWithoutCancellingFirst
testRestoredLocalDraftIsNotAReceiptOrAQueuedAction
testStaleServerDoesNotRetryOnLegacyEndpoint
testCameraKeepsOriginalRefUntilOneResult
testReleasedQuickGeneratesOnTheSimulator
testChoiceFromPreviousAccountCannotSubmitOrCloseCurrentQuestion
testFinalRetractionPrecedesCaptureAndDelivery
testReceiptRequiresBothIdentitiesAndCurrentHistory
testPlannerResumesInOriginalScopeOnly
testCompactApprovalMenuClearsFacesAndSurvivesTranscriptScroll
testPendingQuestionKeepsReturnOutOfChat
testFocusedReturnAndSubmitYieldOneRecoverableCameraTurn
testLostAdviceReceiptKeepsExactPhotosAndDoesNotRepeat
testDeviceQuestionUsesTextOnceAndLiveQueryRequiresApproval
testLookupRecoveryFollowsInlineResultsForBothSavedModes
testInlineLookupKeepsIndependentTaskAndFailedSendReviewable
testLookupNeverHidesUnconfirmedDeliveryOrProtectedPayload""".split()

# The input is the manifest-checked Debug target, not the whole repository.
def inventory(tests):
    names, files = set(), set()
    for path in sorted(tests.glob("*.swift")):
        files.add(path.name)
        text = path.read_text(encoding="utf-8")
        for cls in re.finditer(r"(?m)^\s*(?:final )?class (\w+)\s*:\s*XCTestCase\b", text):
            body = text[cls.end():].split("\n}", 1)[0]
            for method in re.findall(r"(?m)^\s*(?:@\w+\s+)*func (test\w+)\(\)", body):
                names.add(cls[1] + "." + method)
    return names, files


CASE = re.compile(r"Test Case '-\[WingmanTests\.(\w+) (test\w+)\]' (started|passed|failed|skipped)(?: \([\d.]+ seconds?\))?\.?")
SUITE = re.compile(r"Test Suite '([\w. ]+)' (started|passed|failed)(?: at [\d. :+\-]+)?\.?")
TOTAL = re.compile(r"Executed (\d+) tests?, with (?:(\d+) (?:tests? )?skipped and )?(\d+) failures?(?: \(\d+ unexpected\))?(?: in [\d.]+(?: \([\d.]+\))? seconds?)?\.?")
END = re.compile(r"\*\* TEST (?:EXECUTE )?(SUCCEEDED|FAILED) \*\*")
LOCATION = re.compile(r"(?:^|/)([\w-]+\.swift):(\d{1,7})(?::\d+)?: (?:fatal )?error:")
ASSERT = re.compile(r"-\[WingmanTests\.(\w+) (test\w+)\]")
# Only labels, never assertion operands, account information, prompts, URLs or paths.
ISSUE = re.compile(r"\b(?:XCTAssert(?:Equal|NotEqual|True|False|Nil|NotNil|GreaterThan|LessThan|ThrowsError)?|XCTFail|XCTUnwrap|SIGABRT|SIGSEGV|EXC_BAD_ACCESS|SIGKILL)\b")
INFRA = {
    "timeout": r"test case .*(?:exceeded|timed out)|timed out waiting|execution time allowance|test timeout|execution time limit",
    "interruption": r"test runner (?:exited|crashed|interrupted)|test session.*(?:interrupted|cancelled)|lost connection to testmanagerd|early unexpected exit|crashed in|restarting after unexpected exit|testing was cancelled",
    "simulator": r"failed to boot|unable to find a destination|simulator device failed to launch|failed to install the app",
}
STAGE = re.compile(r"Compact approval(?: timeout)? \[(initial-probes|transcript-lookup|question-ready-[12]|history-[12]|reveal-[12])(?= |\])")


class Report:
    def __init__(self, tests):
        self.names, self.files = inventory(tests)
        self.suites = {n.split(".")[0] for n in self.names} | {"All tests", "WingmanTests.xctest", "Selected tests"}
        self.expected = {}
        for name in required:
            matches = [n for n in self.names if n.endswith("." + name)]
            if len(matches) != 1:
                raise ValueError("Missing or ambiguous required declaration: " + name)
            self.expected[name] = matches[0]
        self.events = collections.defaultdict(set)
        self.active, self.issues = set(), set()
        self.suite = self.last = self.summary = None
        self.finish = False
        self.tail = collections.deque(maxlen=12)
        self.progress = time.monotonic()
        self.output = 0

    def issue(self, key):
        if key not in self.issues:
            print("FAIL", key, flush=True)
            self.issues.add(key)

    def location(self):
        return "active=" + (",".join(sorted(self.active)) or "-") + " suite=" + (self.suite or "-") + " last=" + (self.last or "-")

    def consume(self, raw):
        line = re.sub(r"\x1b\[[\d;]*m", "", raw).strip()
        self.output += 1
        # In the build-105 stream, a cut-off OSLog prefix touches a case record.
        line = re.sub(r"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{6}[+-]\d{4} Wingman\[\d+:(?=Test Case )", "", line)
        # Only complete, known XCTest records may enter the safe raw tail.
        match = CASE.fullmatch(line)
        if match:
            key = match[1] + "." + match[2]
            if key not in self.names:
                self.issue("unrecognized XCTest identity")
                return
            event = match[3]
            self.progress = time.monotonic()
            self.tail.append(line)
            if event == "started":
                if self.active - {key}:
                    self.issue("missing terminal event for " + ",".join(sorted(self.active)))
                self.active.add(key)
                print("START", key, flush=True)
                return
            self.active.discard(key)
            self.events[key].add(event)
            self.last = key + "/" + event
            if event != "passed":
                self.issue(key + " " + event)
            elif key in self.expected.values():
                print("PASS", key, flush=True)
            return
        match = SUITE.fullmatch(line)
        if match and match[1] in self.suites:
            self.suite = match[1]
            self.tail.append(line)
            if match[2] == "failed":
                self.issue("suite " + self.suite)
            return
        match = TOTAL.fullmatch(line)
        if match:
            self.tail.append(line)
            if self.suite == "All tests":
                self.summary = line
            if int(match[2] or 0) or int(match[3]):
                self.issue((self.suite or "suite") + " " + line)
            return
        match = END.fullmatch(line)
        if match:
            self.tail.append(line)
            self.finish = match[1] == "SUCCEEDED"
            if not self.finish:
                self.issue("XCTest failure marker")
            return
        # Preserve failure/skip detection even when an unfamiliar format is encountered.
        if re.search(r"Test Case .* (?:failed|skipped)\b|Test skipped|\b[1-9]\d* (?:tests? )?skipped|TEST (?:EXECUTE )?FAILED", line):
            self.issue("failure or skip in other format " + self.location())
        loc = LOCATION.search(line)
        if loc:
            target, kind, stage = ASSERT.search(line), ISSUE.search(line), STAGE.search(line)
            key = target[1] + "." + target[2] if target else None
            filename = loc[1] if loc[1] in self.files else "source"
            self.issue(" ".join([key if key in self.names else self.location(), filename + ":" + loc[2],
                                 kind[0] if kind else "error", stage[1] if stage else ""]).strip())
        for label, pattern in INFRA.items():
            if re.search(pattern, line, re.I):
                self.issue(label + " " + self.location())

    def finish_report(self, status):
        if self.active:
            self.issue("interrupted " + self.location())
        if not self.finish:
            self.issue("missing successful XCTest completion")
        print("xcodebuild status", status, self.location())
        print("Overall XCTest summary:", self.summary or "unavailable (partial stream)")
        counts = collections.Counter(s for events in self.events.values() for s in events)
        print("Unique named events:", dict(counts))
        passed = 0
        for key in self.expected.values():
            events = self.events.get(key, set())
            if events == {"passed"} and key not in self.active:
                passed += 1
            print("REQUIRED", key, "unfinished" if key in self.active else ",".join(sorted(events)) or "unobserved")
        print("Safe XCTest tail (structural records only):")
        for line in self.tail:
            print("|", line)
        if status:
            return status if status > 0 else 128 - status
        if self.issues or passed != len(required):
            return 1
        print("Required native cases passed:", passed)
        return 0


def bundle_issues(report, result):
    """Secondary failure evidence only. Never let an xcresult mask failure or prove a pass."""
    if not result.exists():
        print("No result bundle available")
        return
    try:
        doc = subprocess.run(["xcrun", "xcresulttool", "get", "test-results", "tests",
                              "--path", str(result)], capture_output=True, timeout=15, check=True)
        nodes = list(json.loads(doc.stdout)["testNodes"])
        while nodes:
            node = nodes.pop()
            nodes.extend(node.get("children", []))
            if node.get("nodeType") != "Test Case" or node.get("result") not in ("Failed", "Skipped"):
                continue
            path = node.get("nodeIdentifier", "").removesuffix("()").split("/")
            key = ".".join(path[-2:])
            report.issue("xcresult " + (key if key in report.names else "unknown case") + " " + node["result"])
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError):
        print("Result bundle detail unavailable")


def monitor(report, logfile, command, heartbeat=60, grace=8):
    # Keep the runner's raw output local. A regular file prevents a descendant
    # holding stdout open from blocking the observer after xcodebuild exits.
    signals = []
    def interrupted(number, frame):
        signals.append(number)
    handlers = {sig: signal.signal(sig, interrupted) for sig in (signal.SIGTERM, signal.SIGINT)}
    proc = None
    try:
        with logfile.open("xb") as dest, logfile.open("rb") as stream:
            proc = subprocess.Popen(command, stdout=dest, stderr=subprocess.STDOUT, start_new_session=True)
            pulse, terminate_at = time.monotonic(), None
            while True:
                status = proc.poll()
                while True:
                    at = stream.tell()
                    line = stream.readline()
                    if not line:
                        break
                    if not line.endswith(b"\n") and status is None:
                        stream.seek(at)
                        break
                    report.consume(line.decode("utf-8", errors="replace"))
                now = time.monotonic()
                if signals and terminate_at is None:
                    report.issue("received signal " + str(signals[0]) + " " + report.location())
                    terminate_at = now + grace
                    if status is None:
                        try:
                            os.killpg(proc.pid, signal.SIGTERM)
                        except ProcessLookupError:
                            pass
                if status is not None:
                    return 128 + signals[0] if signals else status
                if terminate_at is not None and now >= terminate_at:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    terminate_at = float("inf")
                if now - pulse >= heartbeat:
                    print("XCTest heartbeat", report.location(), "seconds since last observed case event",
                          int(now - report.progress), "lines", report.output, flush=True)
                    pulse = now
                time.sleep(min(0.25, heartbeat))
    finally:
        if proc is not None and proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
        for sig, handler in handlers.items():
            signal.signal(sig, handler)


def main(args):
    report = Report(Path("Tests"))
    print("Checked source identities:", len(report.names), "required:", len(required), flush=True)
    logfile = Path(args[0])
    if len(args) == 1:
        with logfile.open(errors="replace") as stream:
            for line in stream:
                report.consume(line)
        return report.finish_report(0)
    command = args[1:]
    status = monitor(report, logfile, command)
    result = report.finish_report(status)
    if result and "-resultBundlePath" in command and status not in (130, 143):
        bundle_issues(report, Path(command[command.index("-resultBundlePath") + 1]))
    return result


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
