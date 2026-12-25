"""Zero-dependency USB iPhone inspector using Windows usbmuxd (127.0.0.1:27015) and Apple Lockdown pairing records.
Run: python ios/cable.py [--json]
"""
import argparse
import json
import os
import plistlib
import socket
import ssl
import struct
import tempfile

USBMUX_ADDR = ("127.0.0.1", 27015)
LOCKDOWN_DIR = r"C:\ProgramData\Apple\Lockdown"
LOCKDOWN_PORT = 62078


class UsbmuxError(RuntimeError):
    pass


def _mux_send(sock, tag, payload):
    data = plistlib.dumps(payload)
    sock.sendall(struct.pack("<IIII", 16 + len(data), 1, 8, tag) + data)


def _mux_recv(sock):
    hdr = b""
    while len(hdr) < 16:
        chunk = sock.recv(16 - len(hdr))
        if not chunk:
            raise UsbmuxError("usbmuxd closed connection")
        hdr += chunk
    total, _, _, _ = struct.unpack("<IIII", hdr)
    body = b""
    while len(body) < total - 16:
        chunk = sock.recv(total - 16 - len(body))
        if not chunk:
            raise UsbmuxError("usbmuxd truncated payload")
        body += chunk
    return plistlib.loads(body)


def _ld_send(sock, payload):
    data = plistlib.dumps(payload)
    sock.sendall(struct.pack(">I", len(data)) + data)


def _ld_recv(sock):
    hdr = b""
    while len(hdr) < 4:
        chunk = sock.recv(4 - len(hdr))
        if not chunk:
            raise UsbmuxError("lockdownd closed connection")
        hdr += chunk
    size = struct.unpack(">I", hdr)[0]
    body = b""
    while len(body) < size:
        chunk = sock.recv(size - len(body))
        if not chunk:
            raise UsbmuxError("lockdownd truncated payload")
        body += chunk
    return plistlib.loads(body)


def list_usb_devices():
    with socket.create_connection(USBMUX_ADDR, timeout=3) as s:
        _mux_send(s, 1, {"MessageType": "ListDevices", "ClientVersionString": "prasammsa", "ProgName": "prasammsa"})
        res = _mux_recv(s)
    devices = []
    for dev in res.get("DeviceList", []):
        props = dev.get("Properties", {})
        if props.get("ConnectionType") == "USB":
            devices.append({
                "deviceId": props.get("DeviceID"),
                "udid": props.get("SerialNumber"),
                "productId": props.get("ProductID"),
            })
    return devices


def _connect_device_port(device_id, port):
    s = socket.create_connection(USBMUX_ADDR, timeout=5)
    _mux_send(s, 2, {
        "MessageType": "Connect",
        "ClientVersionString": "prasammsa",
        "ProgName": "prasammsa",
        "DeviceID": device_id,
        "PortNumber": socket.htons(port),
    })
    res = _mux_recv(s)
    if res.get("MessageType") != "Result" or res.get("Number", 1) != 0:
        s.close()
        raise UsbmuxError(f"Connect to port {port} failed: {res}")
    return s


def _find_pairing(udid):
    candidates = [
        os.path.join(LOCKDOWN_DIR, f"{udid}.plist"),
    ]
    if "-" not in udid and len(udid) == 24:
        dashed = f"{udid[:8]}-{udid[8:]}"
        candidates.insert(0, os.path.join(LOCKDOWN_DIR, f"{dashed}.plist"))
    for path in candidates:
        if os.path.exists(path):
            with open(path, "rb") as f:
                return plistlib.load(f), path
    return None, None


def _upgrade_tls(sock, pair):
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    with tempfile.NamedTemporaryFile("wb", delete=False, suffix=".pem") as cf:
        cf.write(pair["HostCertificate"])
        cert_path = cf.name
    with tempfile.NamedTemporaryFile("wb", delete=False, suffix=".pem") as kf:
        kf.write(pair["HostPrivateKey"])
        key_path = kf.name
    try:
        ctx.load_cert_chain(certfile=cert_path, keyfile=key_path)
        return ctx.wrap_socket(sock, server_side=False)
    finally:
        for p in (cert_path, key_path):
            try:
                os.unlink(p)
            except OSError:
                pass


def inspect_iphone():
    devices = list_usb_devices()
    if not devices:
        return {"connected": False, "devices": []}

    dev = devices[0]
    udid = dev["udid"]
    pair, pair_path = _find_pairing(udid)
    info = {
        "connected": True,
        "udid": udid,
        "deviceId": dev["deviceId"],
        "paired": bool(pair),
    }

    sock = _connect_device_port(dev["deviceId"], LOCKDOWN_PORT)
    try:
        _ld_send(sock, {"Label": "prasammsa", "Request": "QueryType"})
        qt = _ld_recv(sock)
        info["lockdownType"] = qt.get("Type")

        if pair:
            _ld_send(sock, {
                "Label": "prasammsa",
                "Request": "StartSession",
                "HostID": pair["HostID"],
                "SystemBUID": pair["SystemBUID"],
            })
            sess = _ld_recv(sock)
            if sess.get("EnableSessionSSL"):
                sock = _upgrade_tls(sock, pair)

            for domain, keys in [
                (None, ["DeviceName", "ProductType", "ProductVersion", "BuildVersion", "WiFiAddress", "DeviceClass"]),
                ("com.apple.mobile.battery", ["BatteryCurrentCapacity", "BatteryIsCharging"]),
                ("com.apple.security.mac.amfi", ["DeveloperModeStatus"]),
            ]:
                req = {"Label": "prasammsa", "Request": "GetValue"}
                if domain:
                    req["Domain"] = domain
                _ld_send(sock, req)
                resp = _ld_recv(sock)
                val = resp.get("Value", {})
                if isinstance(val, dict):
                    for k in keys:
                        if k in val:
                            info[k[0].lower() + k[1:]] = val[k]
            if sess.get("SessionID"):
                _ld_send(sock, {"Label": "prasammsa", "Request": "StopSession", "SessionID": sess["SessionID"]})
                _ld_recv(sock)
    except Exception as exc:
        info["warning"] = str(exc)
    finally:
        try:
            sock.close()
        except OSError:
            pass

    return info


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Inspect USB-connected iPhone via usbmuxd")
    parser.add_argument("--json", action="store_true", help="Output JSON")
    args = parser.parse_args()
    result = inspect_iphone()
    if args.json:
        print(json.dumps(result))
    else:
        if not result.get("connected"):
            print("No iPhone connected over USB.")
        else:
            print(f"Connected: {result.get('deviceName', 'iPhone')} ({result.get('productType', '?')}, iOS {result.get('productVersion', '?')})")
            print(f"UDID: {result.get('udid')} | Paired: {result.get('paired')} | Battery: {result.get('batteryCurrentCapacity', '?')}%")
            if result.get("warning"):
                print(f"Note: {result['warning']}")
