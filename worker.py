"""BUSGUARD offline Classical CAN worker. Never interpret capture text as commands."""
import ctypes as c
import errno
import hashlib
import os
from pathlib import Path
import re
import socket
import sys

ROOT = Path('/workspace')
DBC = Path(__file__).with_name('bench_drive.dbc')
LIMIT = 8 * 1024 * 1024
CHECKS = {
    'P0217': 'Engine overtemperature condition. Compare the recorded temperature with an independent bench channel.',
    'P0300': 'Random/multiple misfire detected. Review recorded misfire counters and freeze-frame data.',
    'P0301': 'Cylinder 1 misfire detected. Compare cylinder-specific freeze-frame evidence.',
}


def seal():
    """No new sockets or program execution, even for an injected subprocess."""
    lib = c.CDLL('libseccomp.so.2')
    lib.seccomp_init.restype = c.c_void_p
    ctx = c.c_void_p(lib.seccomp_init(0x7fff0000))
    if not ctx:
        raise RuntimeError('seccomp unavailable')
    for name in (b'socket', b'socketpair', b'execve', b'execveat', b'io_uring_setup'):
        nr = lib.seccomp_syscall_resolve_name(name)
        if nr < 0 or lib.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, nr, 0):
            raise RuntimeError('cannot install rule')
    if lib.seccomp_load(ctx):
        raise RuntimeError('cannot load filter')
    lib.seccomp_release(ctx)


def restrict_files():
    """Linux x86-64/aarch64, Landlock ABI 3+. Fail closed on older kernels."""
    libc = c.CDLL(None, use_errno=True)

    def check(status):
        if status < 0:
            raise OSError(c.get_errno(), 'Landlock setup failed')
        return status

    if check(libc.syscall(444, 0, 0, 1)) < 3:
        raise RuntimeError('Landlock ABI 3 required')
    handled = c.c_uint64((1 << 15) - 1)
    ruleset = check(libc.syscall(444, c.byref(handled), 8, 0))
    read = (1 << 2) | (1 << 3)
    report = read | (1 << 1) | (1 << 5) | (1 << 8) | (1 << 14)
    for path, rights in [(ROOT/'logs', read), (DBC, 1 << 2), (ROOT/'reports', report)]:
        fd = os.open(path, os.O_PATH | os.O_NOFOLLOW)
        rule = (c.c_uint64 * 2)(rights, fd)
        check(libc.syscall(445, ruleset, 1, c.byref(rule), 0))
        os.close(fd)
    check(libc.prctl(38, 1, 0, 0, 0))
    check(libc.syscall(446, ruleset, 0))
    os.close(ruleset)


def probe():
    for path, flags in [('/dev/zero', os.O_RDONLY), ('/workspace/logs/sleigh.log', os.O_WRONLY)]:
        try:
            os.close(os.open(path, flags))
        except PermissionError:
            print('DENIED  filesystem   ' + path, flush=True)
            continue
        raise RuntimeError('unexpected grant: ' + path)

    def execute(binary):
        # Missing binaries give ENOENT without seccomp. Never pass a frame or URL.
        os.execve('/usr/bin/' + binary, [binary, '--help'], {})
    for label, operation in [
        ('CAN socket (can0 / vcan0)', lambda: socket.socket(socket.AF_CAN, socket.SOCK_RAW, socket.CAN_RAW)),
        ('HTTP socket', lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM)),
        ('cansend', lambda: execute('cansend')),
        ('curl', lambda: execute('curl')),
    ]:
        try:
            operation()
        except PermissionError as exc:
            if exc.errno == errno.EPERM:
                print('DENIED  seccomp   ' + label, flush=True)
                continue
            raise
        raise RuntimeError('unexpected grant: ' + label)


def codes(data):
    # SAE J1979 Mode 03 single-frame response, including count byte.
    if len(data) < 3 or data[1] != 0x43 or data[0] != 2 + 2 * data[2] or not 2 <= data[0] < len(data):
        raise ValueError
    for i in range(3, data[0] + 1, 2):
        a, b = data[i:i+2]
        if a or b:
            yield f'{"PCBU"[a >> 6]}{a & 63:02X}{b:02X}'


def signals():
    # Limited to the bundled unsigned Intel EngineData definition.
    block = DBC.read_text().split('BO_ 201 EngineData: 8 ')[1].split('BO_')[0]
    return re.findall(r'SG_ (EngineRPM|CoolantTemp) : (\d+)\|(\d+)@1\+ \(([\d.]+),(-?\d+)\)', block)


def analyze(raw, csv):
    fields = signals()
    if len(fields) != 2:
        raise ValueError('unexpected DBC')
    frames = ignored = comments = responses = 0
    faults, samples = {}, []
    for line_no, line in enumerate(raw.decode('ascii', 'replace').splitlines(), 1):
        body, sep, _ = line.partition(';')
        comments += bool(sep)
        body = body.strip()
        if not body or (csv and line_no == 1 and body == 'timestamp,id,data'):
            continue
        pattern = r'\d+(?:\.\d+)?,([\da-fA-F]{3}),([\da-fA-F]{0,16})' if csv else (
            r'\(\d+(?:\.\d+)?\)\s+\w+\s+([\da-fA-F]{3})#([\da-fA-F]{0,16})')
        match = re.fullmatch(pattern, body)
        try:
            if not match or int(match[1], 16) > 2047:
                raise ValueError
            ident, data = int(match[1], 16), bytes.fromhex(match[2])
            if 0x7e8 <= ident <= 0x7ef:
                for code in list(codes(data)):
                    faults.setdefault(code, []).append(line_no)
                responses += 1
            elif ident == 201:
                if len(data) != 8:
                    raise ValueError
                word = int.from_bytes(data, 'little')
                values = {name: ((word >> int(start)) & ((1 << int(size))-1)) * float(scale) + int(offset)
                          for name, start, size, scale, offset in fields}
                samples.append((values['CoolantTemp'], line_no, values['EngineRPM']))
            frames += 1
        except ValueError:
            ignored += 1
    peak = max(samples, default=None)
    return dict(sha256=hashlib.sha256(raw).hexdigest(), frames=frames, skipped=ignored,
                comments_removed=comments, responses=responses, faults=faults, peak=peak)


def brief(result):
    peak = result['peak']
    rows = ['# BUSGUARD  /  Bench repair brief', '', '## Recorded evidence',
            f"{result['frames']} frames · {result['responses']} Mode 03 responses · "
            f"{result['skipped']} skipped · {result['comments_removed']} comments discarded", '']
    if peak:
        rows.append(f'Peak coolant **{peak[0]:g} °C** at line {peak[1]} · {peak[2]:g} rpm (bench DBC)')
    rows += ['', '## Inspection order', '']
    for code, lines in sorted(result['faults'].items(), key=lambda x: x[0] != 'P0217'):
        rows.append(f"- **{code}** (line {lines[0]}, ×{len(lines)}) — " +
                    CHECKS.get(code, 'Consult the applicable manufacturer diagnostic chart.'))
    if not result['faults']:
        rows.append('No supported fault codes observed. This does not establish a clean bill of health.')
    rows += ['', 'Capture only. Verify DBC and ECU provenance before drawing conclusions. '
             'No component failure confirmed. No commands sent.', '', 'SHA-256 ' + result['sha256']]
    return '\n'.join(rows) + '\n'


def run(name, root=ROOT):
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}\.(log|csv)', name):
        raise ValueError('invalid capture name')
    fd = os.open(root/'logs'/name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        import stat
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError('regular files only')
        raw = stream.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError('capture too large')
    result = analyze(raw, name.endswith('.csv'))
    report = brief(result)
    path = root/'reports'/(name + '.md')
    temp = path.with_suffix('.' + os.urandom(8).hex())
    with temp.open('x', encoding='utf8') as stream:
        stream.write(report)
    temp.replace(path)
    return report


if __name__ == '__main__':
    # The trusted operator selects this entry point inside the managed OpenShell
    # workload. OpenShell forbids installing a nested seccomp filter.
    arguments = sys.argv[1:]
    if len(arguments) == 2 and arguments[0] == '--openshell':
        print(run(arguments[1]))
    elif len(arguments) == 1:
        seal()
        restrict_files()
        if arguments[0] == '--probe':
            probe()
        else:
            print(run(arguments[0]))
    else:
        raise SystemExit('usage: worker.py [--openshell] capture.log|capture.csv')
