"""署名の検証の実装を選ぶ。Workers では webcrypto.py、テストでは差し替える。

webcrypto.py は JS の実行環境（`js`）に依存するので、使うときまで import しない。
"""

from collections.abc import Callable

from auth import SignatureVerifier

_override: Callable[[str], SignatureVerifier] | None = None


def set_factory(factory: Callable[[str], SignatureVerifier] | None) -> None:
    global _override
    _override = factory


def get_verifier(certs_url: str) -> SignatureVerifier:
    if _override is not None:
        return _override(certs_url)
    import webcrypto

    return webcrypto.make_verifier(certs_url)
