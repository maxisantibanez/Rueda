"""Migrate the existing local Rueda DB. No source mutations or remote deletes."""
import sqlite3
from contextlib import closing
from pathlib import Path

from turso import Turso, upload


def main():
    source = Path(__file__).resolve().parent / "data" / "bolsa_santiago.db"
    remote = Turso.configured(required=True)
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("BEGIN")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("Hay referencias incompletas en SQLite.")
        remote.initialize()
        upload(remote, db)


if __name__ == "__main__":
    main()
