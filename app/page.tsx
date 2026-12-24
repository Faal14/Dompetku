'use client';
import { useEffect, useState } from 'react';

type Tx = { id: number; j: string; k: string; n: number; t: string }; // n > 0 pemasukan, n < 0 pengeluaran

const NAMA = 'Faal';
const SALDO_AWAL = 0;
const KATEGORI = ['Makanan', 'Transportasi', 'Tagihan', 'Hiburan'];
const WARNA: Record<string, string> = { Makanan: 'var(--blue)', Transportasi: 'var(--green)', Tagihan: 'var(--pink)', Hiburan: 'var(--yellow)' };
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

class GalatApi extends Error {
  constructor(public status: number, pesan: string) {
    super(pesan);
  }
}

async function api(path: string, method = 'GET', body?: unknown) {
  const r = await fetch(`/api/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => null);
    throw new GalatApi(r.status, typeof d?.detail === 'string' ? d.detail : 'Data tidak valid.');
  }
  return r.json();
}

const rp = (n: number) => `${n < 0 ? '−' : ''}Rp${Math.abs(n).toLocaleString('id-ID')}`;

export default function Page() {
  const [data, setData] = useState<Tx[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [tab, setTab] = useState(0);
  const [keluar, setKeluar] = useState(true);
  const [kategori, setKategori] = useState('Makanan');
  const [jumlah, setJumlah] = useState('');
  const [catatan, setCatatan] = useState('');
  const [pesan, setPesan] = useState('');
  const [now, setNow] = useState<Date>(new Date(0));
  const [saldoAwal, setSaldoAwal] = useState(SALDO_AWAL);
  const [edit, setEdit] = useState<number | null>(null);
  const [galat, setGalat] = useState(false);
  const [geser, setGeser] = useState(0); // 0 = bulan ini, -1 = bulan lalu, dst.
  const [auth, setAuth] = useState<'cek' | 'atur' | 'masuk' | 'ok'>('cek');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [galatPin, setGalatPin] = useState('');

  useEffect(() => {
    const tunggu = new Promise((r) => setTimeout(r, 2000));
    (async () => {
      try {
        const st = await api('auth/status');
        if (st.masuk) {
          const o = await api('state');
          setData(o.data);
          setSaldoAwal(o.saldo);
          setAuth('ok');
        } else {
          setAuth(st.pin_diatur ? 'masuk' : 'atur');
        }
        await tunggu;
        setNow(new Date());
        setMemuat(false);
      } catch {
        setGalat(true);
      }
    })();
  }, []);

  const tampil = new Date(now.getFullYear(), now.getMonth() + geser, 1);
  const bulanIni = data.filter((x) => {
    const d = new Date(x.t);
    return d.getFullYear() === tampil.getFullYear() && d.getMonth() === tampil.getMonth();
  });
  const pemasukan = bulanIni.filter((x) => x.n > 0).reduce((a, x) => a + x.n, 0);
  const pengeluaran = bulanIni.filter((x) => x.n < 0).reduce((a, x) => a - x.n, 0);
  const terpakai = (k: string) => bulanIni.filter((x) => x.k === k && x.n < 0).reduce((a, x) => a - x.n, 0);
  const saldo = data.reduce((a, x) => a + x.n, saldoAwal);
  const daftar = data.map((x, i) => ({ x, i })).filter(({ x }) => bulanIni.includes(x));
  const minggu = [0, 1, 2, 3, 4].map((w) => {
    const d = bulanIni.filter((x) => Math.floor((new Date(x.t).getDate() - 1) / 7) === w);
    return {
      masuk: d.filter((x) => x.n > 0).reduce((a, x) => a + x.n, 0),
      keluar: d.filter((x) => x.n < 0).reduce((a, x) => a - x.n, 0),
    };
  });
  const puncak = Math.max(1, ...minggu.flatMap((m) => [m.masuk, m.keluar]));

  async function jalankan(path: string, method: string, body?: unknown) {
    try {
      const o = await api(path, method, body);
      setData(o.data);
      setSaldoAwal(o.saldo);
      return true;
    } catch (e) {
      if (e instanceof GalatApi && e.status === 401) setAuth('masuk');
      else setPesan('Gagal menyimpan. Pastikan server Python berjalan.');
      return false;
    }
  }

  function ubahSaldo(v: number) {
    setSaldoAwal(v);
    api('saldo', 'PUT', { saldo: v }).catch(() => setPesan('Gagal menyimpan ke server.'));
  }

  function reset() {
    setEdit(null);
    setJumlah('');
    setCatatan('');
  }

  function bukaEdit(i: number) {
    const x = data[i];
    setEdit(i);
    setKeluar(x.n < 0);
    setKategori(x.n < 0 ? x.k : 'Makanan');
    setJumlah(String(Math.abs(x.n)));
    setCatatan(x.j);
    setPesan('');
    setTab(1);
  }

  async function simpan() {
    const n = parseInt(jumlah, 10) || 0;
    if (n <= 0) return setPesan('Isi jumlah lebih dari 0.');
    const k = keluar ? kategori : 'Pemasukan';
    const badan = { j: catatan.trim() || k, k, n: keluar ? -n : n };
    const ok = edit === null ? await jalankan('transaksi', 'POST', badan) : await jalankan(`transaksi/${data[edit].id}`, 'PUT', badan);
    if (!ok) return;
    setPesan(edit === null ? 'Transaksi tersimpan.' : 'Perubahan tersimpan.');
    reset();
    setTab(0);
  }

  async function hapus() {
    if (edit === null) return;
    if (!(await jalankan(`transaksi/${data[edit].id}`, 'DELETE'))) return;
    setPesan('Transaksi dihapus.');
    reset();
    setTab(0);
  }

  async function kirimPin(e: React.FormEvent) {
    e.preventDefault();
    setGalatPin('');
    if (!/^\d{4,8}$/.test(pin)) return setGalatPin('PIN harus 4–8 angka.');
    if (auth === 'atur' && pin !== pin2) return setGalatPin('PIN dan ulangannya tidak sama.');
    try {
      await api(auth === 'atur' ? 'auth/atur' : 'auth/masuk', 'POST', { pin });
      const o = await api('state');
      setData(o.data);
      setSaldoAwal(o.saldo);
      setPin('');
      setPin2('');
      setTab(0);
      setAuth('ok');
    } catch (err) {
      setGalatPin(err instanceof GalatApi ? err.message : 'Tidak bisa terhubung ke server.');
    }
  }

  async function kunci() {
    try {
      await api('auth/keluar', 'POST');
    } catch {}
    setData([]);
    reset();
    setTab(0);
    setAuth('masuk');
  }

  if (galat)
    return (
      <div className="shell splash">
        <div className="logo">!</div>
        <h1>Server belum jalan</h1>
        <p>Jalankan backend Python di port 8000, lalu refresh halaman ini.</p>
      </div>
    );

  if (memuat)
    return (
      <div className="shell splash">
        <div className="logo">Rp</div>
        <div>
          <h1 style={{ fontSize: 40 }}>DompetKu</h1>
          <p style={{ fontSize: 17, margin: '8px 0 0' }}>Catat uangmu, tanpa ribet.</p>
        </div>
        <div className="bar" role="progressbar" aria-label="Memuat"><div /></div>
        <b style={{ fontSize: 14 }}>MEMUAT DATA…</b>
      </div>
    );

  if (auth !== 'ok')
    return (
      <div className="shell splash">
        <div className="logo">Rp</div>
        <div>
          <h1 style={{ fontSize: 30 }}>{auth === 'atur' ? 'Buat PIN' : 'Masukkan PIN'}</h1>
          <p style={{ margin: '8px 0 0' }}>{auth === 'atur' ? 'PIN 4–8 angka untuk mengunci data keuanganmu.' : 'Data keuanganmu dikunci.'}</p>
        </div>
        <form onSubmit={kirimPin} className="stack" style={{ width: '100%' }}>
          <label className="box">
            <div className="label">PIN</div>
            <input type="password" inputMode="numeric" autoComplete={auth === 'atur' ? 'new-password' : 'current-password'} maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} style={{ fontSize: 28, letterSpacing: 6 }} />
          </label>
          {auth === 'atur' && (
            <label className="box">
              <div className="label">Ulangi PIN</div>
              <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} style={{ fontSize: 28, letterSpacing: 6 }} />
            </label>
          )}
          {galatPin && <div role="alert" className="label">{galatPin}</div>}
          <button className="box" type="submit" style={{ background: 'var(--yellow)', minHeight: 56 }}>{auth === 'atur' ? 'SIMPAN PIN' : 'MASUK'}</button>
        </form>
      </div>
    );

  const bln = `${BULAN[tampil.getMonth()]} ${tampil.getFullYear()}`;

  const Kartu = ({ label, nilai, warna, besar }: { label: string; nilai: number; warna: string; besar?: boolean }) => (
    <div className="box" style={{ background: warna }}>
      <div className="label">{label}</div>
      <div className={besar ? 'big' : 'mid'}>{rp(nilai)}</div>
    </div>
  );

  const pilihBulan = (
    <div className="pill">
      <button className="mini" aria-label="Bulan sebelumnya" onClick={() => setGeser(geser - 1)}>‹</button>
      <b>{bln}</b>
      <button className="mini" aria-label="Bulan berikutnya" disabled={geser >= 0} onClick={() => setGeser(geser + 1)}>›</button>
    </div>
  );

  const Ikon = ({ d }: { d: string }) => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d={d} fillRule="evenodd" /></svg>
  );
  const menu = [
    { l: 'Beranda', t: 0, d: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z' },
    { l: 'Pengeluaran', t: 2, d: 'M4 5h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM15 11h7v4h-7a2 2 0 0 1 0-4z' },
    { l: 'Statistik', t: 3, d: 'M3 11h4v9H3zM10 4h4v16h-4zM17 8h4v12h-4z' },
  ];
  const buka = (t: number) => {
    if (edit !== null) reset();
    setPesan('');
    setTab(t);
  };

  return (
    <div className="shell">
      <main className="app stack">
        {tab === 0 && (
          <>
            <div className="who">
              <div className="avatar" aria-hidden="true">{NAMA[0]}</div>
              <div>
                <div className="nama">Halo, {NAMA}!</div>
                <div className="small">Catat uangmu, tanpa ribet.</div>
              </div>
            </div>
            {pilihBulan}
            {pesan && <div role="status" className="label">{pesan}</div>}
            <Kartu label="Total saldo" nilai={saldo} warna="var(--yellow)" besar />
            <div className="row">
              <Kartu label="↓ Pemasukan" nilai={pemasukan} warna="var(--green)" />
              <Kartu label="↑ Pengeluaran" nilai={pengeluaran} warna="var(--pink)" />
            </div>
            <h2>Transaksi terbaru</h2>
            <div className="small">Ketuk transaksi untuk mengubah atau menghapus.</div>
            {daftar.length === 0 && <div className="box">Belum ada transaksi bulan ini. Ketuk tombol + untuk mulai.</div>}
            {daftar.slice(0, 10).map(({ x, i }) => (
              <button className="box between" key={x.id} onClick={() => bukaEdit(i)} style={{ textAlign: 'left', fontWeight: 500, fontSize: 15 }}>
                <span className="who">
                  <span className="dot" style={{ background: WARNA[x.k] ?? 'var(--green)' }}>{x.k[0]}</span>
                  <span>
                    <b style={{ display: 'block', fontSize: 16 }}>{x.j}</b>
                    <span className="small">{x.k} · {new Date(x.t).getDate()} {BULAN[new Date(x.t).getMonth()]}</span>
                  </span>
                </span>
                <b>{x.n > 0 ? '+' : ''}{rp(x.n)}</b>
              </button>
            ))}
          </>
        )}

        {tab === 1 && (
          <>
            <h1>{edit === null ? 'Catat transaksi' : 'Ubah transaksi'}</h1>
            <div className="row">
              <button className="box" style={{ background: keluar ? 'var(--pink)' : '#fff' }} onClick={() => setKeluar(true)}>Pengeluaran</button>
              <button className="box" style={{ background: !keluar ? 'var(--green)' : '#fff' }} onClick={() => setKeluar(false)}>Pemasukan</button>
            </div>
            <label className="box" style={{ background: 'var(--yellow)' }}>
              <div className="label">Jumlah (Rp)</div>
              <input className="amount" inputMode="numeric" value={jumlah ? Number(jumlah).toLocaleString('id-ID') : ''} placeholder="0" onChange={(e) => setJumlah(e.target.value.replace(/\D/g, '').slice(0, 12))} />
            </label>
            {keluar && (
              <>
                <b style={{ fontSize: 17 }}>Kategori</b>
                <div className="grid">
                  {KATEGORI.map((k) => (
                    <button key={k} className="box" style={{ minHeight: 64, background: kategori === k ? 'var(--blue)' : '#fff' }} onClick={() => setKategori(k)}>{k}</button>
                  ))}
                </div>
              </>
            )}
            <label className="box">
              <div className="label">Catatan</div>
              <input value={catatan} onChange={(e) => setCatatan(e.target.value)} />
            </label>
            <button className="box" style={{ background: 'var(--green)', minHeight: 58 }} onClick={simpan}>{edit === null ? 'SIMPAN TRANSAKSI' : 'SIMPAN PERUBAHAN'}</button>
            {edit !== null && (
              <div className="row">
                <button className="box" onClick={() => { reset(); setTab(0); }}>BATAL</button>
                <button className="box" style={{ background: 'var(--pink)' }} onClick={() => { if (window.confirm('Hapus transaksi ini?')) hapus(); }}>HAPUS</button>
              </div>
            )}
            {pesan && <div role="status" className="label">{pesan}</div>}
          </>
        )}

        {tab === 2 && (
          <>
            <h1>Pengeluaran</h1>
            {pilihBulan}
            <Kartu label={`Total pengeluaran ${BULAN[tampil.getMonth()]}`} nilai={pengeluaran} warna="var(--pink)" besar />
            {KATEGORI.map((k) => {
              const v = terpakai(k);
              const p = pengeluaran > 0 ? v / pengeluaran : 0;
              return (
                <div className="box stack" style={{ gap: 8 }} key={k}>
                  <div className="between"><b style={{ fontSize: 16 }}>{k}</b><b>{rp(v)}</b></div>
                  <div className="bar"><div style={{ width: `${p * 100}%`, background: WARNA[k] }} /></div>
                  <div className="small">{Math.round(p * 100)}% dari total pengeluaran</div>
                </div>
              );
            })}
          </>
        )}

        {tab === 3 && (
          <>
            <h1>Statistik</h1>
            {pilihBulan}
            <div className="box stack" style={{ gap: 10 }}>
              <div className="between">
                <b>Per minggu</b>
                <span className="small">
                  <i style={{ display: 'inline-block', width: 12, height: 12, background: 'var(--green)', border: '2px solid var(--ink)', marginRight: 4 }} />masuk{' '}
                  <i style={{ display: 'inline-block', width: 12, height: 12, background: 'var(--pink)', border: '2px solid var(--ink)', marginRight: 4 }} />keluar
                </span>
              </div>
              <div role="img" aria-label="Grafik pemasukan dan pengeluaran per minggu" style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 130, borderBottom: '3px solid var(--ink)' }}>
                {minggu.map((m, i) => (
                  <div key={i} style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', gap: 4 }}>
                    <div style={{ flex: 1, height: `${(m.masuk / puncak) * 100}%`, background: 'var(--green)', border: m.masuk ? '2px solid var(--ink)' : 0, borderRadius: '6px 6px 0 0' }} />
                    <div style={{ flex: 1, height: `${(m.keluar / puncak) * 100}%`, background: 'var(--pink)', border: m.keluar ? '2px solid var(--ink)' : 0, borderRadius: '6px 6px 0 0' }} />
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {minggu.map((_, i) => <span key={i} className="small" style={{ flex: 1, textAlign: 'center' }}>M{i + 1}</span>)}
              </div>
            </div>
            <label className="box between">
              <b>Saldo awal (Rp)</b>
              <input style={{ width: 150, textAlign: 'right', border: '2px solid var(--ink)', borderRadius: 8, padding: 4 }} inputMode="numeric" value={saldoAwal.toLocaleString('id-ID')} onChange={(e) => ubahSaldo(parseInt(e.target.value.replace(/\D/g, '').slice(0, 12), 10) || 0)} />
            </label>
            <button className="box" onClick={kunci}>KUNCI APLIKASI</button>
          </>
        )}
      </main>

      <div className="fabwrap">
        {tab !== 1 && <button className="fab" aria-label="Catat transaksi" onClick={() => buka(1)}>+</button>}
      </div>
      <nav className="nav" aria-label="Menu utama">
        {menu.map((m) => (
          <button key={m.t} className={`nav-i${tab === m.t ? ' on' : ''}`} aria-label={m.l} aria-current={tab === m.t ? 'page' : undefined} onClick={() => buka(m.t)}>
            <Ikon d={m.d} />
            <span>{m.l}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
