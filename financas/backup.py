"""Cópia consistente do banco SQLite (inclui o que ainda está no -wal).

    python -m financas.backup caminho/copia.db     # um arquivo (ex.: para subir ao servidor)
    python -m financas.backup                      # data/backups/financas-AAAA-MM-DD.db
    python -m financas.backup pasta --keep 14      # cópia do dia numa pasta, guarda as 14 mais novas

Pode rodar com o app e o sync no ar: usa VACUUM INTO, que lê um retrato do banco.
"""
import argparse
from datetime import date
from pathlib import Path

from . import db


def backup_to(dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".tmp")
    tmp.unlink(missing_ok=True)
    conn = db.connect()
    try:
        conn.execute("VACUUM INTO ?", (str(tmp),))
    finally:
        conn.close()
    tmp.replace(dest)  # só troca a cópia anterior depois que a nova terminou
    return dest


def backup_rotating(folder: Path, keep: int) -> Path:
    dest = backup_to(folder / f"financas-{date.today().isoformat()}.db")
    old = sorted(folder.glob("financas-????-??-??.db"))[:-keep] if keep > 0 else []
    for f in old:
        f.unlink()
    return dest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("destino", nargs="?", help="arquivo .db ou pasta (padrão: pasta backups ao lado do banco)")
    parser.add_argument("--keep", type=int, default=14, help="cópias mantidas na pasta (padrão 14)")
    args = parser.parse_args()
    target = Path(args.destino) if args.destino else db.db_path().parent / "backups"
    if target.suffix == ".db":
        print(f"Cópia gravada em {backup_to(target)}")
    else:
        print(f"Cópia gravada em {backup_rotating(target, args.keep)}")


if __name__ == "__main__":
    main()
