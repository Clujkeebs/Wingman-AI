"""Private Mac entry point. No source generation or test execution in --check mode."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import subprocess as sp
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from observer import ALL, REQUIRED, SMOKE, Observer, inspect_bundle, labels, receipt

IOS = "6e60022c48998ea69e504379820c71a8b221c974"
FIXTURE = "8921794397234d3c1e93709160d97e2b66c692ea4d3f1095ea8466273bae0fb3"
QUICK = "7eff8b9aba57fc45700851a9228f4bc95108d8a4d8363248723a77902b3e1ead"
CPUS = {"arm64", "x86_64"}
RUNTIME = re.compile(r"com\.apple\.CoreSimulator\.SimRuntime\.iOS-(\d{1,2}(?:-\d{1,2}){1,2})")
PAD = re.compile(r"com\.apple\.CoreSimulator\.SimDeviceType\.iPad[A-Za-z0-9.-]{0,75}")
UUID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
SIM = ["xcrun", "simctl"]
PROJECT = ["-project", "Wingman.xcodeproj", "-scheme", "Wingman", "-configuration", "Debug"]
STAGE = "arguments"

class Stop(Exception):
    pass

def need(condition):
    if not condition:
        raise Stop

def phase(label):
    global STAGE
    STAGE = label
    receipt(label, state="begin")

def digest(path):
    need(path.is_file() and not path.is_symlink())
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def object_id(kind, data):
    return hashlib.sha1(kind + b" " + str(len(data)).encode() + b"\0" + data).digest()

def tree(path, files):
    need(path.is_dir() and not path.is_symlink())
    body = bytearray()
    for p in sorted(path.iterdir(), key=lambda f: os.fsencode(f.name)+ (b"/" if f.is_dir() else b"")):
        need(not p.is_symlink())
        if p.is_dir():
            mode, oid = b"40000", tree(p, files)
        else:
            need(p.is_file())
            files.append(p)
            mode = b"100755" if p.stat().st_mode & 0o100 else b"100644"
            oid = object_id(b"blob", p.read_bytes())
        body.extend(mode + b" " + os.fsencode(p.name) + b"\0" + oid)
    return object_id(b"tree", body)

def verify(root):
    files = []
    need(tree(root/"ios", files).hex() == IOS and len(files) == 192)
    need(not (root/"tools").is_symlink() and digest(root/"tools/slow_files.py") == FIXTURE)
    names = []
    tests = list((root/"ios/Tests").glob("*.swift"))
    for file in tests:
        source = file.read_text(encoding="utf8")
        for cls in re.finditer(r"(?m)^\s*(?:final )?class (\w+)\s*:\s*XCTestCase\b", source):
            text = source[cls.end():].split("\n}",1)[0]
            for method in re.findall(r"(?m)^\s*(?:@\w+\s+)*func (test\w+)\(\)",text):
                names.append(cls[1] + "." + method)
    need(set(names) == ALL and len(names) == len(ALL))
    receipt("inputs", ios=IOS, files=len(files), testFiles=len(tests), declarations=len(names),
            required=len(REQUIRED), smoke=SMOKE, fixturePinned=True)

def version(s):
    need(isinstance(s, str) and re.fullmatch(r"\d{1,3}(?:\.\d{1,3}){0,3}",s))
    return s

def select(runtimes, devices, sdk="18.5"):
    available = {r["identifier"]: version(r["version"]) for r in runtimes
                 if RUNTIME.fullmatch(r["identifier"]) and r.get("isAvailable") is True
                 and r["version"].split(".")[:2]==sdk.split(".")[:2]}
    receipt("runtime-inventory", available=sorted(set(available.values()))[:24])
    choices = []
    for runtime, rows in devices.items():
        if runtime not in available:
            continue
        numeric = tuple(map(int, available[runtime].split(".")))
        for row in rows:
            typ = row.get("deviceTypeIdentifier","")
            if numeric[0] >= 18 and PAD.fullmatch(typ) and row.get("isAvailable") is True:
                choices.append((numeric, runtime, typ))
    need(choices)
    _, runtime, typ = max(choices)
    family = next((label for label in ("iPad-Pro", "iPad-Air", "iPad-mini")
                   if typ.split(".")[-1].startswith(label)), "iPad")
    receipt("selected", runtime=available[runtime], family=family, strategy="matching-sdk")
    return runtime, typ

def check_device(rows, runtime, typ, uid):
    hits = [d for d in rows.get(runtime,[]) if d.get("udid") == uid]
    need(len(hits)==1 and hits[0].get("state") == "Booted" and
         hits[0].get("deviceTypeIdentifier")==typ and hits[0].get("isAvailable") is True)

def eligible(raw, uid):
    section = raw.partition("Available destinations for")[2].partition("Ineligible destinations")[0]
    return any(re.search(r"platform:\s*iOS Simulator\b",line) and
               re.search(r"\bid:\s*"+re.escape(uid)+r"(?=[,\s}])",line,re.I)
               for line in section.splitlines())

def test_args(runner, uid, mode, bundle):
    need(mode in ("smoke","full") and UUID.fullmatch(uid))
    args = ["xcodebuild","test-without-building","-xctestrun",str(runner),"-destination","id="+uid,
            "-destination-timeout","180","-parallel-testing-enabled","NO","-test-timeouts-enabled","YES",
            "-maximum-test-execution-time-allowance","420","-resultBundlePath",str(bundle)]
    if mode == "smoke":
        args.append("-only-testing:WingmanTests/"+SMOKE.replace(".","/"))
    return args

def run_tool(phase_id, args, timeout=60):
    phase(phase_id)
    try:
        result = sp.run(args, capture_output=True, timeout=timeout)
    except sp.TimeoutExpired:
        receipt(phase_id, state="timeout")
        raise Stop
    raw = result.stdout.decode(errors="replace")
    if result.returncode:
        hints = set()
        for buf in (raw, result.stderr.decode(errors="replace")):
            for block in (buf[:8192], buf[-8192:]):
                hints.update(labels(block))
        if phase_id=="unsigned-build":
            known={p.name for p in Path.cwd().rglob("*.swift")}
            found=set()
            for line in (raw+"\n"+result.stderr.decode(errors="replace")).splitlines():
                m=re.search(r"(?:/|^)(\w+\.swift):(\d{1,7}):(\d{1,6}): (?:fatal )?error: (.*)",line)
                if m and m[1] in known:
                    code=next((tag for tag in ("cannot convert","cannot infer","cannot assign","cannot find","cannot use","missing","property","actor-isolated","ambiguous","type","expected","expression","no member","unavailable","invalid","extra argument","does not conform","return","not allowed") if tag in m[4].lower()),"swift-error")
                    key=(m[1],int(m[2]),int(m[3]),code)
                    if key not in found and len(found)<20:
                        receipt("compile-location",file=key[0],line=key[1],column=key[2],category=code)
                        found.add(key)
        receipt(phase_id, exit=result.returncode, hints=sorted(hints))
        raise Stop
    receipt(phase_id, exit=0)
    return raw.strip()

def stop_group(proc):
    if proc.poll() is not None:
        return
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sig)
            proc.wait(timeout=5)
            return
        except ProcessLookupError:
            break
        except sp.TimeoutExpired:
            pass
    proc.wait(timeout=5)

def capture(observer, args, log, deadline):
    """Regular files avoid waiting for inherited pipes. No raw text is forwarded."""
    start = pulse = time.monotonic()
    with log.open("xb") as dst, log.open("rb") as src:
        try:
            p = sp.Popen(args, stdout=dst, stderr=sp.STDOUT, start_new_session=True)
        except OSError:
            observer.problem("tool-unavailable")
            return 69
        try:
            while True:
                status = p.poll()
                for _ in range(4096):
                    mark = src.tell()
                    line = src.readline(262144)
                    if not line:
                        if status is not None:
                            return status
                        break
                    if not line.endswith(b"\n") and status is None and len(line)<262144:
                        src.seek(mark)
                        break
                    if len(line)==262144:
                        observer.problem("record-too-large")
                    observer.consume(line.decode(errors="replace"))
                now = time.monotonic()
                if now-start > deadline:
                    observer.problem("observer-deadline")
                    return 124
                if now-pulse > 60:
                    receipt(observer.mode+"-heartbeat", lines=observer.lines, active=observer.active,
                            distinct=len(observer.started), elapsed=int(now-start))
                    pulse = now
                if status is None:
                    time.sleep(.2)
        finally:
            stop_group(p)

def observe(mode, runner, uid, scratch):
    phase(mode+"-launch")
    result = scratch / (mode+".xcresult")
    need(not result.exists())
    observer = Observer(mode)
    status = capture(observer, test_args(runner, uid, mode, result), scratch/(mode+".log"),
                     900 if mode=="smoke" else 3600)
    receipt(mode+"-process", exit=status, observed=len(observer.started), bundleDirectory=result.is_dir())
    bundle = inspect_bundle(result, not observer.started)
    key = "completeSmoke" if mode == "smoke" else "completeFull"
    if not bundle.get(key):
        observer.problem("incomplete-structured-case-records")
    return observer.finish(status, bundle)

def stages(prepare, execute):
    for mode in ("smoke","full"):
        prepare(mode)
        code = execute(mode)
        if code:
            if mode == "smoke":
                receipt("full", state="blocked-by-smoke", requiredUnobserved=len(REQUIRED))
            return code
    return 0

def check_fixture(proc, empty):
    for _ in range(20):
        need(proc.poll() is None)
        conn = http.client.HTTPConnection("127.0.0.1",8155,timeout=2)
        try:
            conn.request("GET","/log")
            reply = conn.getresponse()
            need(reply.status == 200 and (not empty or
                 (reply.getheader("Content-Length")=="0" and not reply.read(1))))
            need(proc.poll() is None)
            return
        except (OSError, http.client.HTTPException):
            time.sleep(.15)
        finally:
            conn.close()
    raise Stop

def pin_products(files):
    return tuple(digest(f) for f in files)

def build(scratch):
    phase("machine")
    cpu = platform.machine()
    need(cpu in CPUS)
    receipt("machine", architecture=cpu, macOS=version(platform.mac_ver()[0]))
    xcode = run_tool("xcode",["xcodebuild","-version"])
    x = re.fullmatch(r"Xcode (\d{1,3}(?:\.\d{1,3}){0,2})\nBuild version (\d{1,3}[A-Z]\d{1,6}[a-z]?)",xcode)
    need(x)
    receipt("compiler", version=x[1], build=x[2])
    sdk = version(run_tool("simulator-sdk",["xcrun","--sdk","iphonesimulator","--show-sdk-version"]))
    receipt("sdk", simulator=sdk)
    need(int(sdk.split(".")[0]) >= 18)
    run_tool("generate",["xcodegen","generate"])
    derived = scratch/"derived"
    common = PROJECT + ["-derivedDataPath",str(derived),"-skipPackageUpdates"]
    run_tool("unsigned-build",["xcodebuild",*common,"-sdk","iphonesimulator",
             "-destination","generic/platform=iOS Simulator","ARCHS=arm64 x86_64","ONLY_ACTIVE_ARCH=NO",
             "CODE_SIGNING_ALLOWED=NO","CODE_SIGNING_REQUIRED=NO","ENABLE_DEBUG_DYLIB=NO","build-for-testing"],1800)
    phase("products")
    directory = derived/"Build/Products"
    runs = list(directory.glob("*.xctestrun"))
    receipt("runner", count=len(runs))
    need(len(runs)==1)
    files = [runs[0]]
    for label, leaf in (("host","Wingman"),("tests","PlugIns/WingmanTests.xctest/WingmanTests")):
        paths = list(directory.glob("*iphonesimulator/Wingman.app/"+leaf))
        need(len(paths)==1)
        files.append(paths[0])
        archs = run_tool(label+"-arch",["xcrun","lipo","-archs",str(paths[0])]).split()
        receipt(label+"-slices", values=sorted(CPUS.intersection(archs)), matchesHost=cpu in archs)
        need(cpu in archs)
    # The arm64 simulator must be able to load the test bundle and all embedded
    # code. Use a disposable ad-hoc seal, as for the repo's photo check. No identity.
    if cpu == "arm64":
        app = files[1].parent
        need(app.name == "Wingman.app" and app.parent.name.endswith("-iphonesimulator"))
        libs = list(app.glob("Frameworks/*[Ll]lama*.framework"))
        need(len(libs)==1)
        # --deep on a flat iOS app can miss the embedded binary framework.
        # Sign the innermost code first, then explicitly verify each child.
        objects = [p for p in app.rglob("*") if not p.is_symlink()
                   and p.suffix in (".dylib",".framework",".xctest",".appex")]
        objects.sort(key=lambda p:(-len(p.parts),str(p)))
        for item in objects+[app]:
            kind = item.suffix[1:]
            run_tool("seal-"+kind,["codesign","--force","--sign","-",str(item)],120)
        for item in objects+[app]:
            run_tool("verify-"+item.suffix[1:],["codesign","--verify","--strict",str(item)],120)
        run_tool("simulator-seal",["codesign","--verify","--deep","--strict",str(app)],120)
        receipt("simulator-dependencies", runtimeFrameworks=len(libs), debugLibrary=(app/"Wingman.debug.dylib").exists())
    return files, common

def mac(scratch, quick):
    files, common = build(scratch)
    signatures = pin_products(files)
    runtimes = json.loads(run_tool("runtimes",SIM+["list","runtimes","-j"]))["runtimes"]
    # CoreSimulator may still register the runtime after bootstatus returns.
    # Bound that wait separately from the unchanged XCTest case limits.
    def devices():
        return json.loads(run_tool("devices",SIM+["list","devices","available","-j"],300))["devices"]
    before = devices()
    runtime, typ = select(runtimes,before,version(run_tool("runtime-sdk",["xcrun","--sdk","iphonesimulator","--show-sdk-version"])))
    uid = run_tool("create",SIM+["create","Wingman253-"+str(os.getpid()),typ,runtime])
    need(UUID.fullmatch(uid) and not any(d.get("udid")==uid for rows in before.values() for d in rows))
    server = None
    cleaned = False
    try:
        run_tool("boot",SIM+["boot",uid])
        run_tool("bootstatus",SIM+["bootstatus",uid,"-b"],600)
        phase("start-loopback")
        server = sp.Popen([sys.executable,"-I","-B","../tools/slow_files.py"],
                          env=dict(os.environ,WINGLET_QUICK_TEST_FILE=str(quick)),
                          stdout=sp.DEVNULL,stderr=sp.DEVNULL,start_new_session=True)
        def prepare(mode):
            phase(mode+"-pin")
            need(pin_products(files)==signatures)
            rows = devices()
            phase(mode+"-booted-ipad")
            check_device(rows,runtime,typ,uid)
            run_tool(mode+"-registry",SIM+["listapps",uid],180)
            desc = run_tool(mode+"-destination",["xcodebuild",*common,"-showdestinations"],240)
            match = eligible(desc,uid)
            receipt(mode+"-destination-match", available=match)
            need(match)
            phase(mode+"-fixture")
            check_fixture(server, mode=="smoke")
            need(pin_products(files)==signatures)
            receipt(mode+"-ready", sameRunnerAndBinaries=True, selectedIPadEligible=True,
                    appRegistryReady=True, loopbackReady=True)
        def execute(mode):
            code = observe(mode, files[0], uid, scratch)
            if not code:
                phase(mode+"-postflight")
                need(server.poll() is None and pin_products(files)==signatures)
            return code
        code = stages(prepare,execute)
    finally:
        try:
            if server is not None:
                stop_group(server)
        finally:
            for op in ("shutdown","delete"):
                try:
                    p = sp.run(SIM+[op,uid],stdout=sp.DEVNULL,stderr=sp.DEVNULL,timeout=60)
                    if op=="delete":
                        cleaned=p.returncode==0
                except (OSError,sp.SubprocessError):
                    pass
            receipt("cleanup", disposableDeleted=cleaned)
    return code or (0 if cleaned else 69)

def main(args):
    need(len(args)==2 and args[0] in ("--check","--run"))
    root = Path(args[1]).resolve()
    phase("source")
    verify(root)
    if args[0]=="--check":
        receipt("dry-check", state="source-only", observedNativeStarts=0)
        return 0
    phase("disposable-ci-mac")
    if platform.system()!="Darwin" or os.environ.get("WINGMAN_DISPOSABLE_CI")!="1":
        receipt("disposable-ci-mac",state="needs-disposable-ci-mac",requiredUnobserved=len(REQUIRED))
        return 69
    phase("quick-checksum")
    quick = Path(os.environ["WINGLET_QUICK_TEST_FILE"]).resolve()
    need(digest(quick)==QUICK)
    keep = {k:v for k,v in os.environ.items() if k in
            {"PATH","HOME","TMPDIR","DEVELOPER_DIR","USER","LOGNAME","CFFIXED_USER_HOME"}}
    os.environ.clear()
    os.environ.update(keep,LANG="en_US.UTF-8",LC_ALL="en_US.UTF-8")
    need(os.environ.get("HOME") and os.environ.get("USER") and os.environ.get("LOGNAME"))
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="native253-") as tmp:
        scratch = Path(tmp).resolve()
        phase("isolated-copy")
        shutil.copytree(root/"ios",scratch/"ios",symlinks=True)
        (scratch/"tools").mkdir()
        shutil.copyfile(root/"tools/slow_files.py",scratch/"tools/slow_files.py")
        verify(scratch)
        cwd = Path.cwd()
        try:
            os.chdir(scratch/"ios")
            return mac(scratch,quick)
        finally:
            os.chdir(cwd)

if __name__=="__main__":
    def interrupt(*_):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,interrupt)
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        receipt(STAGE, state="interrupted")
        sys.exit(130)
    except Exception:
        receipt(STAGE, state="blocked", rootCause="unknown")
        sys.exit(69)
