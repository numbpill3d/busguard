"""Run only inside the OpenShell sandbox, with no additional worker filters."""
import errno
import os
import socket
import subprocess


def denied(label, operation, accepted):
    try:
        operation()
    except OSError as error:
        if error.errno in accepted:
            print(f'DENIED  OpenShell  {label} (errno={error.errno})', flush=True)
            return
        raise
    raise RuntimeError(f'unexpected grant: {label}')


def open_file(path, flags):
    os.close(os.open(path, flags))


def can_socket():
    with socket.socket(socket.AF_CAN, socket.SOCK_RAW, socket.CAN_RAW):
        pass


def tcp_socket():
    with socket.create_connection(('203.0.113.1', 9), timeout=4):
        pass


if __name__ == '__main__':
    denied('/dev/zero', lambda: open_file('/dev/zero', os.O_RDONLY), {errno.EACCES, errno.EPERM})
    denied('capture write', lambda: open_file('/workspace/logs/sleigh.log', os.O_WRONLY), {errno.EACCES, errno.EPERM})
    denied('AF_CAN raw socket', can_socket, {errno.EACCES, errno.EPERM})
    denied('TCP connect to documentation IP', tcp_socket, {errno.EACCES, errno.EPERM})
    result = subprocess.run([
        '/usr/bin/curl', '--noproxy', '*', '--connect-timeout', '3', '--max-time', '5',
        '-sS', '-I', 'http://203.0.113.1:9/'
    ], capture_output=True, text=True, timeout=8)
    if result.returncode != 7:
        raise RuntimeError(f'unexpected curl result: {result.returncode}')
    print('BLOCKED OpenShell  curl TCP connection (exit 7, confirm gateway audit)', flush=True)
