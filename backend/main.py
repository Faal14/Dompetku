import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from fastapi import Cookie, Depends, FastAPI, HTTPException, Response
from pydantic import BaseModel, Field, model_validator

# Jika DATABASE_URL diisi (PostgreSQL), data disimpan di sana. Jika tidak, memakai file SQLite lokal.
DATABASE_URL = os.getenv("DATABASE_URL")
PG = bool(DATABASE_URL)
if PG:
    import psycopg
    from psycopg.rows import dict_row

DB = Path(os.getenv("DB_PATH", Path(__file__).with_name("dompetku.db")))
COOKIE = "dompetku_sesi"
COOKIE_AMAN = os.getenv("COOKIE_SECURE", "0") == "1"  # isi 1 saat sudah memakai HTTPS
SESI_DETIK = 30 * 24 * 3600
MAKS_GAGAL = 5
KUNCI_DETIK = 15 * 60
KATEGORI = ("Makanan", "Transportasi", "Tagihan", "Hiburan")
MAKS = 1_000_000_000_000

app = FastAPI(title="DompetKu API")


@app.middleware("http")
async def tanpa_cache(request, call_next):
    resp = await call_next(request)
    resp.headers["Cache-Control"] = "no-store"
    return resp


def db():
    if PG:
        return psycopg.connect(DATABASE_URL, row_factory=dict_row)
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    return c


def jalan(c, q: str, p=()):
    return c.execute(q.replace("?", "%s") if PG else q, p)


def meta_get(c, k: str, default=None):
    r = jalan(c, "SELECT v FROM meta WHERE k = ?", (k,)).fetchone()
    return r["v"] if r else default


def meta_set(c, k: str, v) -> None:
    jalan(c, "INSERT INTO meta VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", (k, str(v)))


def hash_pin(pin: str, garam: bytes) -> str:
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), garam, 200_000).hex()


def simpan_pin(c, pin: str) -> None:
    garam = secrets.token_bytes(16)
    meta_set(c, "pin_garam", garam.hex())
    meta_set(c, "pin_hash", hash_pin(pin, garam))


def sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def init() -> None:
    pk = "SERIAL PRIMARY KEY" if PG else "INTEGER PRIMARY KEY AUTOINCREMENT"
    with closing(db()) as c, c:
        jalan(c, f"CREATE TABLE IF NOT EXISTS transaksi(id {pk}, j TEXT NOT NULL, k TEXT NOT NULL, n BIGINT NOT NULL, t TEXT NOT NULL)")
        jalan(c, "CREATE TABLE IF NOT EXISTS pengaturan(kunci TEXT PRIMARY KEY, nilai BIGINT NOT NULL)")
        jalan(c, "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL)")
        jalan(c, "CREATE TABLE IF NOT EXISTS sesi(h TEXT PRIMARY KEY, sampai BIGINT NOT NULL)")
        jalan(c, "INSERT INTO pengaturan VALUES ('saldo', 0) ON CONFLICT DO NOTHING")
        if PG:  # Supabase membuka tabel lewat API publik; RLS tanpa kebijakan menutupnya (backend tetap bisa akses)
            for tabel in ("transaksi", "pengaturan", "meta", "sesi"):
                jalan(c, f"ALTER TABLE {tabel} ENABLE ROW LEVEL SECURITY")
        awal = os.getenv("PIN_AWAL", "")  # PIN pertama dari environment, agar orang lain tidak bisa mengaturnya duluan
        if re.fullmatch(r"\d{4,8}", awal) and meta_get(c, "pin_hash") is None:
            simpan_pin(c, awal)


init()


# ---------- PIN dan sesi ----------
class PinIn(BaseModel):
    pin: str = Field(pattern=r"^\d{4,8}$")


def pasang_cookie(resp: Response, token: str) -> None:
    resp.set_cookie(COOKIE, token, max_age=SESI_DETIK, httponly=True, samesite="lax", secure=COOKIE_AMAN, path="/")


def buat_sesi(c) -> str:
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    jalan(c, "DELETE FROM sesi WHERE sampai < ?", (now,))
    jalan(c, "INSERT INTO sesi VALUES (?, ?)", (sha(token), now + SESI_DETIK))
    return token


def sesi_valid(token: str | None) -> bool:
    if not token:
        return False
    with closing(db()) as c:
        r = jalan(c, "SELECT sampai FROM sesi WHERE h = ?", (sha(token),)).fetchone()
    return bool(r) and r["sampai"] > time.time()


def wajib_masuk(dompetku_sesi: str | None = Cookie(default=None)) -> None:
    if not sesi_valid(dompetku_sesi):
        raise HTTPException(401, "Belum masuk")


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/auth/status")
def status(dompetku_sesi: str | None = Cookie(default=None)):
    with closing(db()) as c:
        diatur = meta_get(c, "pin_hash") is not None
    return {"pin_diatur": diatur, "masuk": sesi_valid(dompetku_sesi)}


@app.post("/api/auth/atur")
def atur(p: PinIn, resp: Response):
    with closing(db()) as c, c:
        if meta_get(c, "pin_hash") is not None:
            raise HTTPException(409, "PIN sudah diatur")
        simpan_pin(c, p.pin)
        token = buat_sesi(c)
    pasang_cookie(resp, token)
    return {"ok": True}


@app.post("/api/auth/masuk")
def masuk(p: PinIn, resp: Response):
    now = int(time.time())
    galat = None
    token = ""
    with closing(db()) as c, c:
        h = meta_get(c, "pin_hash")
        if h is None:
            galat = (409, "PIN belum diatur")
        else:
            kunci = int(meta_get(c, "kunci_sampai", "0"))
            if kunci > now:
                galat = (429, f"Terlalu banyak percobaan. Coba lagi dalam {(kunci - now + 59) // 60} menit.")
            elif not hmac.compare_digest(hash_pin(p.pin, bytes.fromhex(meta_get(c, "pin_garam"))), h):
                gagal = int(meta_get(c, "gagal", "0")) + 1
                if gagal >= MAKS_GAGAL:
                    meta_set(c, "kunci_sampai", now + KUNCI_DETIK)
                    meta_set(c, "gagal", 0)
                    galat = (429, f"Terlalu banyak percobaan. Coba lagi dalam {KUNCI_DETIK // 60} menit.")
                else:
                    meta_set(c, "gagal", gagal)
                    galat = (401, f"PIN salah. Sisa percobaan: {MAKS_GAGAL - gagal}")
            else:
                meta_set(c, "gagal", 0)
                token = buat_sesi(c)
    if galat:  # dilempar setelah commit, supaya hitungan gagal tersimpan
        raise HTTPException(*galat)
    pasang_cookie(resp, token)
    return {"ok": True}


@app.post("/api/auth/keluar")
def keluar(resp: Response, dompetku_sesi: str | None = Cookie(default=None)):
    if dompetku_sesi:
        with closing(db()) as c, c:
            jalan(c, "DELETE FROM sesi WHERE h = ?", (sha(dompetku_sesi),))
    resp.delete_cookie(COOKIE, path="/")
    return {"ok": True}


# ---------- Data keuangan (wajib masuk) ----------
class TxIn(BaseModel):
    j: str = Field(min_length=1, max_length=100)
    k: str
    n: int = Field(ge=-MAKS, le=MAKS)  # positif = pemasukan, negatif = pengeluaran

    @model_validator(mode="after")
    def cek(self):
        if self.k == "Pemasukan":
            if self.n <= 0:
                raise ValueError("Pemasukan harus bernilai positif")
        elif self.k in KATEGORI:
            if self.n >= 0:
                raise ValueError("Pengeluaran harus bernilai negatif")
        else:
            raise ValueError("Kategori tidak dikenal")
        return self


class SaldoIn(BaseModel):
    saldo: int = Field(ge=-MAKS, le=MAKS)


def state() -> dict:
    with closing(db()) as c:
        data = [dict(r) for r in jalan(c, "SELECT id, j, k, n, t FROM transaksi ORDER BY t DESC, id DESC").fetchall()]
        saldo = jalan(c, "SELECT nilai FROM pengaturan WHERE kunci = 'saldo'").fetchone()["nilai"]
    return {"data": data, "saldo": saldo}


AMAN = [Depends(wajib_masuk)]


@app.get("/api/state", dependencies=AMAN)
def ambil():
    return state()


@app.post("/api/transaksi", dependencies=AMAN)
def tambah(tx: TxIn):
    t = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with closing(db()) as c, c:
        jalan(c, "INSERT INTO transaksi (j, k, n, t) VALUES (?, ?, ?, ?)", (tx.j.strip(), tx.k, tx.n, t))
    return state()


@app.put("/api/transaksi/{id}", dependencies=AMAN)
def ubah(id: int, tx: TxIn):
    with closing(db()) as c, c:
        cur = jalan(c, "UPDATE transaksi SET j = ?, k = ?, n = ? WHERE id = ?", (tx.j.strip(), tx.k, tx.n, id))
        if cur.rowcount == 0:
            raise HTTPException(404, "Transaksi tidak ditemukan")
    return state()


@app.delete("/api/transaksi/{id}", dependencies=AMAN)
def hapus(id: int):
    with closing(db()) as c, c:
        cur = jalan(c, "DELETE FROM transaksi WHERE id = ?", (id,))
        if cur.rowcount == 0:
            raise HTTPException(404, "Transaksi tidak ditemukan")
    return state()


@app.put("/api/saldo", dependencies=AMAN)
def set_saldo(s: SaldoIn):
    with closing(db()) as c, c:
        jalan(c, "UPDATE pengaturan SET nilai = ? WHERE kunci = 'saldo'", (s.saldo,))
    return state()
