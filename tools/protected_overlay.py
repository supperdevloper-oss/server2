"""Write only an explicit map of verified code members. Never put unencrypted
customer-specific deployment settings or owner files in the downloads folder."""
import os
import tempfile
from pathlib import Path

import pyzipper


def require(condition):
    if not condition:
        raise ValueError('Release verification failed; no output published')


def protected_overlay(output, data, key):
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as f:
        tmp = Path(f.name)
    try:
        with pyzipper.AESZipFile(tmp, 'w', compression=pyzipper.ZIP_DEFLATED, compresslevel=9, encryption=pyzipper.WZ_AES) as z:
            z.setpassword(key)
            z.setencryption(pyzipper.WZ_AES, nbits=256)
            for n in data:
                z.writestr(n, data[n])
        with pyzipper.AESZipFile(tmp) as z:
            require(z.namelist() == list(data) and all(i.wz_aes_strength == 3 and i.flag_bits & 1 for i in z.infolist()))
            require(all(z.read(n, pwd=key) == data[n] for n in data))
            for n in data:
                try:
                    z.read(n, pwd=b'not-the-owner-code')
                except RuntimeError:
                    continue
                raise ValueError('A member was not protected')
        os.chmod(tmp, 0o644)
        os.replace(tmp, output)
    finally:
        tmp.unlink(missing_ok=True)
