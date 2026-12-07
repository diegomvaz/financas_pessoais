"""Perfis do app: a conta pessoal e a demonstração.

Cada perfil lê as credenciais Pluggy do ambiente e só fica disponível quando
elas estão definidas:

    pessoal  PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_ITEM_IDS
    demo     DEMO_CLIENT_ID,   DEMO_CLIENT_SECRET,   DEMO_ITEM_IDS

O stack público só configura a demo (o docker-compose.yml nem repassa PLUGGY_*); a
conta pessoal roda no docker-compose.pessoal.yml, alcançável só pela rede Tailscale.
"""
import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Profile:
    id: str
    name: str
    env_prefix: str
    read_only: bool

    def credentials(self) -> tuple[str, str] | None:
        cid = os.getenv(f"{self.env_prefix}_CLIENT_ID", "").strip()
        secret = os.getenv(f"{self.env_prefix}_CLIENT_SECRET", "").strip()
        return (cid, secret) if cid and secret else None

    def env_item_ids(self) -> list[str]:
        raw = os.getenv(f"{self.env_prefix}_ITEM_IDS", "")
        return [i.strip().lower() for i in raw.split(",") if i.strip()]

    @property
    def enabled(self) -> bool:
        return self.credentials() is not None

    def to_json(self) -> dict:
        return {"id": self.id, "name": self.name, "readOnly": self.read_only}


PROFILES = {
    p.id: p
    for p in (
        Profile("pessoal", "Minha conta", "PLUGGY", read_only=False),
        Profile("demo", "Demonstração", "DEMO", read_only=True),
    )
}


def enabled_profiles() -> list[Profile]:
    return [p for p in PROFILES.values() if p.enabled]


def get(profile_id: str) -> Profile | None:
    p = PROFILES.get(profile_id)
    return p if p and p.enabled else None
