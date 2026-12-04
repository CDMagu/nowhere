"""Verify that the installed CA bundle distrusts the compromised emSign chain."""
from pathlib import Path

import certifi
from cryptography import x509
from cryptography.x509.oid import NameOID


def test_certifi_distrusts_compromised_emsign_root():
    # GHSA-6q48-6c7w-9gw2: compromised intermediate keys chain to this root.
    # Inspect the actual bundle, rather than only checking the dependency pin.
    certificates = x509.load_pem_x509_certificates(Path(certifi.where()).read_bytes())
    assert certificates, 'The CA bundle must not be empty.'
    trusted_names = {
        name.value
        for certificate in certificates
        for name in certificate.subject.get_attributes_for_oid(NameOID.COMMON_NAME)
    }
    assert 'emSign ECC Root CA - G3' not in trusted_names
