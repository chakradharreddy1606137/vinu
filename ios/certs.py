"""Generates a local Root CA and TLS server certificate for Prasamsa HTTPS on LAN/Tailscale/iPhone.
Run: python ios/certs.py
"""
import datetime
import ipaddress
import os
import socket
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CERT_DIR = os.path.join(ROOT, "data", "certs")
CA_CERT_DER = os.path.join(CERT_DIR, "prasamsa-ca.cer")
CA_CERT_PEM = os.path.join(CERT_DIR, "ca-cert.pem")
CA_KEY_PEM = os.path.join(CERT_DIR, "ca-key.pem")
SRV_CERT_PEM = os.path.join(CERT_DIR, "server-cert.pem")
SRV_KEY_PEM = os.path.join(CERT_DIR, "server-key.pem")


def _local_ips():
    ips = {"127.0.0.1"}
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addr = info[4][0]
            if not addr.startswith("169.254."):
                ips.add(addr)
    except OSError:
        pass
    return sorted(ips)


def ensure_certs(extra_hosts=()):
    os.makedirs(CERT_DIR, exist_ok=True)
    now = datetime.datetime.now(datetime.timezone.utc)

    if not (os.path.exists(CA_CERT_PEM) and os.path.exists(CA_KEY_PEM) and os.path.exists(CA_CERT_DER)):
        ca_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        subject = issuer = x509.Name([
            x509.NameAttribute(NameOID.COMMON_NAME, "Prasamsa Local CA"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Prasamsa"),
        ])
        ca_cert = (
            x509.CertificateBuilder()
            .subject_name(subject)
            .issuer_name(issuer)
            .public_key(ca_key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=1825))
            .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
            .add_extension(x509.KeyUsage(
                digital_signature=True, key_cert_sign=True, crl_sign=True,
                content_commitment=False, key_encipherment=False, data_encipherment=False,
                key_agreement=False, encipher_only=False, decipher_only=False,
            ), critical=True)
            .sign(ca_key, hashes.SHA256())
        )
        with open(CA_KEY_PEM, "wb") as f:
            f.write(ca_key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        with open(CA_CERT_PEM, "wb") as f:
            f.write(ca_cert.public_bytes(serialization.Encoding.PEM))
        with open(CA_CERT_DER, "wb") as f:
            f.write(ca_cert.public_bytes(serialization.Encoding.DER))
    else:
        with open(CA_KEY_PEM, "rb") as f:
            ca_key = serialization.load_pem_private_key(f.read(), password=None)
        with open(CA_CERT_PEM, "rb") as f:
            ca_cert = x509.load_pem_x509_certificate(f.read())

    srv_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    san_items = [x509.DNSName("localhost")]
    for host in extra_hosts:
        if host:
            try:
                san_items.append(x509.IPAddress(ipaddress.ip_address(host)))
            except ValueError:
                san_items.append(x509.DNSName(host.rstrip(".")))
    for ip in _local_ips():
        san_items.append(x509.IPAddress(ipaddress.ip_address(ip)))

    srv_subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    srv_cert = (
        x509.CertificateBuilder()
        .subject_name(srv_subject)
        .issuer_name(ca_cert.subject)
        .public_key(srv_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=825))
        .add_extension(x509.SubjectAlternativeName(san_items), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .sign(ca_key, hashes.SHA256())
    )
    with open(SRV_KEY_PEM, "wb") as f:
        f.write(srv_key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    with open(SRV_CERT_PEM, "wb") as f:
        f.write(srv_cert.public_bytes(serialization.Encoding.PEM))

    return {
        "caDer": CA_CERT_DER,
        "serverCert": SRV_CERT_PEM,
        "serverKey": SRV_KEY_PEM,
        "ips": _local_ips(),
    }


if __name__ == "__main__":
    import json
    print(json.dumps(ensure_certs(["chakradhar.tail3fedd2.ts.net"]), indent=2))
