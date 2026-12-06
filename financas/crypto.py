"""Criptografia das credenciais Pluggy dos usuários (Fernet / AES-128 + HMAC).

A chave vem de ENCRYPTION_KEY. Gere uma com:
    python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
Se a chave for perdida ou trocada, as credenciais salvas ficam ilegíveis e cada
usuário precisa cadastrá-las de novo (as transações continuam no banco).
"""
import os

from cryptography.fernet import Fernet


def _fernet() -> Fernet:
    return Fernet(os.environ["ENCRYPTION_KEY"].encode())


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    return _fernet().decrypt(token.encode()).decode()
